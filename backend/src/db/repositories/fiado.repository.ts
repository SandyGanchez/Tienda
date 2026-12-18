import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { TABLE_NAME, docClient } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import {
  BaseDynamoRepository,
  queryAllDynamo,
  validarLimiteTransaccion,
  type ItemTransaccion,
} from '../base.repository';
import { idempotencyRepository } from './idempotency.repository';
import { errorFuncional } from '../../utils/formatters';
import { aCentavos, deCentavos } from '../../utils/money';

export interface MovimientoCuentaEntity {
  idMov: number;
  uuidMov?: string | null;
  idCliente: number;
  clienteNombre: string;
  clienteTelefono?: string | null;
  idSuc: number;
  idEmp: number;
  empleadoNombre: string;
  tipo: 'CARGO' | 'ABONO';
  monto: number;
  saldoAnterior: number;
  saldoNuevo: number;
  idVenta?: number | null;
  idSesionCaja?: number | null;
  concepto: string;
  metodoPago?: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
  fechaHora: string;
  fecha: string;
  createdAt: string;
}

export interface ClienteCuentaEntity {
  idCliente: number;
  nombreCliente: string;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
  telefono?: string | null;
  correoCliente?: string | null;
  direccion?: string | null;
  notas?: string | null;
  saldoDeudor?: number;
  limiteCredito?: number | null;
  ultimoCargo?: string | null;
  ultimoAbono?: string | null;
  estadoCliente?: boolean;
  createdAt?: string;
}

export interface IFiadoRepository {
  listClientesDeudores(idSuc: number): Promise<ClienteCuentaEntity[]>;
  getClienteById(idCliente: number): Promise<ClienteCuentaEntity | null>;
  getHistorialCuenta(idCliente: number): Promise<MovimientoCuentaEntity[]>;
  registrarAbono(data: {
    uuidAbono?: string | null;
    idCliente: number;
    idSuc: number;
    idEmp: number;
    empleadoNombre: string;
    monto: number | string;
    metodoPago: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
    concepto?: string | null;
    idSesionCaja?: number | null;
  }): Promise<MovimientoCuentaEntity>;
  registrarCargo(data: {
    idCliente: number;
    idSuc: number;
    idEmp: number;
    empleadoNombre: string;
    monto: number | string;
    idVenta?: number | null;
    concepto?: string | null;
  }): Promise<MovimientoCuentaEntity>;
  crearClienteRapido(data: {
    nombreCliente: string;
    apellidoPatCliente?: string;
    apellidoMatCliente?: string;
    telefono: string;
    correoCliente?: string;
    limiteCredito?: number | null;
    deudaInicial?: number | null;
    direccion?: string;
    notas?: string;
    idSuc: number;
    idEmp: number;
    empleadoNombre?: string;
  }): Promise<ClienteCuentaEntity>;
}

function esCancelacionTransaccion(error: unknown): boolean {
  return error instanceof Error && error.name === 'TransactionCanceledException';
}

export class FiadoRepository extends BaseDynamoRepository<ClienteCuentaEntity> implements IFiadoRepository {
  async listClientesDeudores(_idSuc: number): Promise<ClienteCuentaEntity[]> {
    const clientes = await this.queryAll('GSI1PK = :pk', { ':pk': 'CLIENTES' }, { indexName: 'GSI1' });

    return clientes.sort((a, b) => {
      const saldoA = Number(a.saldoDeudor || 0);
      const saldoB = Number(b.saldoDeudor || 0);
      if (saldoB !== saldoA) {
        return saldoB - saldoA;
      }
      const nombreA = `${a.nombreCliente || ''} ${a.apellidoPatCliente || ''}`.trim();
      const nombreB = `${b.nombreCliente || ''} ${b.apellidoPatCliente || ''}`.trim();
      return nombreA.localeCompare(nombreB);
    });
  }

  async getClienteById(idCliente: number): Promise<ClienteCuentaEntity | null> {
    return this.getByKey(Keys.cliente(idCliente), true);
  }

  async getHistorialCuenta(idCliente: number): Promise<MovimientoCuentaEntity[]> {
    return queryAllDynamo<MovimientoCuentaEntity>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      expressionAttributeValues: {
        ':pk': `CLI#${idCliente}`,
        ':skPrefix': 'MOV_CUENTA#',
      },
      scanIndexForward: false,
      consistentRead: true,
    });
  }

  async registrarAbono(data: {
    uuidAbono?: string | null;
    idCliente: number;
    idSuc: number;
    idEmp: number;
    empleadoNombre: string;
    monto: number | string;
    metodoPago: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
    concepto?: string | null;
    idSesionCaja?: number | null;
  }): Promise<MovimientoCuentaEntity> {
    if (data.uuidAbono) {
      const record = await idempotencyRepository.getRecord(data.uuidAbono, 'ABONO');
      if (record) {
        const item = (await this.getByKey(
          Keys.movimientoCuenta(data.idCliente, record.targetId),
        )) as unknown as MovimientoCuentaEntity | null;
        if (item) return item;
      }
    }

    const cliente = await this.getClienteById(data.idCliente);
    if (!cliente) {
      throw errorFuncional('Cliente no encontrado', 404);
    }

    const montoCentavos = aCentavos(data.monto);
    if (montoCentavos === null || montoCentavos <= 0) {
      throw errorFuncional('El monto del abono debe ser mayor a cero', 400);
    }
    const saldoAnteriorCentavos = aCentavos(cliente.saldoDeudor ?? 0) ?? 0;
    const saldoNuevoCentavos = Math.max(0, saldoAnteriorCentavos - montoCentavos);
    const saldoAnterior = deCentavos(saldoAnteriorCentavos);
    const saldoNuevo = deCentavos(saldoNuevoCentavos);
    const monto = deCentavos(montoCentavos);

    const idMov = await getNextSequence('movimientoCuenta', 1);
    const now = new Date().toISOString();
    const fecha = now.slice(0, 10);
    const nombreCliente = [cliente.nombreCliente, cliente.apellidoPatCliente].filter(Boolean).join(' ');
    const concepto = data.concepto?.trim() || `Abono a cuenta de fiado - ${data.metodoPago}`;

    const movItem: MovimientoCuentaEntity = {
      idMov,
      uuidMov: data.uuidAbono || null,
      idCliente: data.idCliente,
      clienteNombre: nombreCliente,
      clienteTelefono: cliente.telefono || null,
      idSuc: data.idSuc,
      idEmp: data.idEmp,
      empleadoNombre: data.empleadoNombre,
      tipo: 'ABONO',
      monto,
      saldoAnterior,
      saldoNuevo,
      idSesionCaja: data.idSesionCaja || null,
      concepto,
      metodoPago: data.metodoPago,
      fechaHora: now,
      fecha,
      createdAt: now,
    };

    const transactItems: ItemTransaccion[] = [
      // 1. Actualizar saldo del cliente con control optimista del saldo leído
      {
        Update: {
          TableName: TABLE_NAME,
          Key: Keys.cliente(data.idCliente),
          UpdateExpression: 'SET saldoDeudor = :nuevo, ultimoAbono = :ahora',
          ConditionExpression:
            'attribute_exists(PK) AND (saldoDeudor = :saldoAnterior OR (attribute_not_exists(saldoDeudor) AND :saldoAnterior = :cero))',
          ExpressionAttributeValues: {
            ':nuevo': saldoNuevo,
            ':saldoAnterior': saldoAnterior,
            ':cero': 0,
            ':ahora': now,
          },
        },
      },
      // 2. Registrar movimiento de cuenta
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.movimientoCuenta(data.idCliente, idMov),
            GSI1PK: `SUC#${data.idSuc}#FIADOS`,
            GSI1SK: `${now}#MOV#${idMov}`,
            ...movItem,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    // 3. Si hay sesión de caja activa y el pago fue en efectivo, abonar físicamente al cajón de caja
    if (data.idSesionCaja && data.metodoPago === 'EFECTIVO') {
      const idMovCaja = await getNextSequence('movimientoCaja', 1);
      transactItems.push(
        {
          Put: {
            TableName: TABLE_NAME,
            Item: {
              ...Keys.movimientoCaja(data.idSuc, idMovCaja),
              GSI1PK: `SESION#${data.idSesionCaja}#MOVIMIENTOS`,
              GSI1SK: now,
              idMovimientoCaja: idMovCaja,
              idSuc: data.idSuc,
              idEmp: data.idEmp,
              idSesionCaja: data.idSesionCaja,
              uuidMovimientoCaja: `abono-${data.uuidAbono || idMov}`,
              tipoMovimiento: 'INGRESO',
              monto,
              concepto: `Abono de fiado - ${nombreCliente}`,
              fechaHora: now,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: Keys.sesionCaja(data.idSuc, data.idSesionCaja),
            UpdateExpression: 'ADD totalIngresos :monto',
            ConditionExpression: 'attribute_exists(PK) AND estado = :abierta',
            ExpressionAttributeValues: {
              ':monto': monto,
              ':abierta': 'ABIERTA',
            },
          },
        },
      );
    }

    // 4. Idempotencia atómica
    if (data.uuidAbono) {
      transactItems.push(
        idempotencyRepository.buildTransactItem(data.uuidAbono, 'ABONO', idMov, {
          idSuc: data.idSuc,
          idEmp: data.idEmp,
          idCliente: data.idCliente,
        }),
      );
    }

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        if (data.uuidAbono) {
          const record = await idempotencyRepository.getRecord(data.uuidAbono, 'ABONO');
          if (record) {
            const existente = await this.getByKey(Keys.movimientoCuenta(data.idCliente, record.targetId));
            if (existente) return existente as unknown as MovimientoCuentaEntity;
          }
        }
        throw errorFuncional('La cuenta del cliente fue actualizada por otra operación. Intenta nuevamente.', 409);
      }
      throw error;
    }
    return movItem;
  }

  async registrarCargo(data: {
    idCliente: number;
    idSuc: number;
    idEmp: number;
    empleadoNombre: string;
    monto: number | string;
    idVenta?: number | null;
    concepto?: string | null;
  }): Promise<MovimientoCuentaEntity> {
    const cliente = await this.getClienteById(data.idCliente);
    if (!cliente) {
      throw errorFuncional('Cliente para cargo no encontrado', 404);
    }

    const montoCentavos = aCentavos(data.monto);
    if (montoCentavos === null || montoCentavos <= 0) {
      throw errorFuncional('El monto del cargo debe ser mayor a cero', 400);
    }
    const saldoAnteriorCentavos = aCentavos(cliente.saldoDeudor ?? 0) ?? 0;
    const saldoNuevoCentavos = saldoAnteriorCentavos + montoCentavos;
    const saldoAnterior = deCentavos(saldoAnteriorCentavos);
    const saldoNuevo = deCentavos(saldoNuevoCentavos);
    const monto = deCentavos(montoCentavos);

    const idMov = await getNextSequence('movimientoCuenta', 1);
    const now = new Date().toISOString();
    const fecha = now.slice(0, 10);
    const nombreCliente = [cliente.nombreCliente, cliente.apellidoPatCliente, cliente.apellidoMatCliente]
      .filter(Boolean)
      .join(' ');

    const conceptoDefault = data.idVenta ? `Compra a crédito - Folio #${data.idVenta}` : 'Cargo a cuenta';

    const movItem: MovimientoCuentaEntity = {
      idMov,
      idCliente: data.idCliente,
      clienteNombre: nombreCliente,
      clienteTelefono: cliente.telefono || null,
      idSuc: data.idSuc,
      idEmp: data.idEmp,
      empleadoNombre: data.empleadoNombre,
      tipo: 'CARGO',
      monto,
      saldoAnterior,
      saldoNuevo,
      idVenta: data.idVenta ? Number(data.idVenta) : null,
      concepto: data.concepto || conceptoDefault,
      fechaHora: now,
      fecha,
      createdAt: now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Update: {
          TableName: TABLE_NAME,
          Key: Keys.cliente(data.idCliente),
          UpdateExpression: 'SET saldoDeudor = :nuevo, ultimoCargo = :ahora',
          ConditionExpression:
            'attribute_exists(PK) AND (saldoDeudor = :saldoAnterior OR (attribute_not_exists(saldoDeudor) AND :saldoAnterior = :cero))',
          ExpressionAttributeValues: {
            ':nuevo': saldoNuevo,
            ':saldoAnterior': saldoAnterior,
            ':cero': 0,
            ':ahora': now,
          },
        },
      },
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.movimientoCuenta(data.idCliente, idMov),
            GSI1PK: `SUC#${data.idSuc}#FIADOS`,
            GSI1SK: `${now}#MOV#${idMov}`,
            ...movItem,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        throw errorFuncional('La cuenta del cliente fue actualizada por otra operación. Intenta nuevamente.', 409);
      }
      throw error;
    }
    return movItem;
  }

  async crearClienteRapido(data: {
    nombreCliente: string;
    apellidoPatCliente?: string;
    apellidoMatCliente?: string;
    telefono: string;
    correoCliente?: string;
    limiteCredito?: number | null;
    deudaInicial?: number | null;
    direccion?: string;
    notas?: string;
    idSuc: number;
    idEmp: number;
    empleadoNombre?: string;
  }): Promise<ClienteCuentaEntity> {
    const idCliente = await getNextSequence('cliente', 4);
    const now = new Date().toISOString();
    const telLimpio = (data.telefono || '').replace(/[^0-9]/g, '');
    const deudaIniCentavos = Math.max(0, aCentavos(data.deudaInicial ?? 0) ?? 0);
    const deudaIni = deCentavos(deudaIniCentavos);

    const item: ClienteCuentaEntity = {
      idCliente,
      nombreCliente: data.nombreCliente.trim(),
      apellidoPatCliente: data.apellidoPatCliente?.trim() || '',
      apellidoMatCliente: data.apellidoMatCliente?.trim() || '',
      correoCliente: data.correoCliente?.trim() || `vecino_${idCliente}@tienda.local`,
      telefono: telLimpio,
      direccion: data.direccion?.trim() || null,
      notas: data.notas?.trim() || null,
      saldoDeudor: deudaIni,
      limiteCredito: data.limiteCredito ? Number(data.limiteCredito) : null,
      ultimoCargo: deudaIni > 0 ? now : null,
      estadoCliente: true,
      createdAt: now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.cliente(idCliente),
            GSI1PK: 'CLIENTES',
            GSI1SK: [item.nombreCliente, item.apellidoPatCliente, item.apellidoMatCliente].filter(Boolean).join(' '),
            GSI2PK: `TEL#${telLimpio}`,
            GSI2SK: `CLI#${idCliente}`,
            ...item,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    if (deudaIniCentavos > 0) {
      const idMov = await getNextSequence('movimientoCuenta', 1);
      const nombreCompleto = [item.nombreCliente, item.apellidoPatCliente, item.apellidoMatCliente]
        .filter(Boolean)
        .join(' ');
      const movInicial: MovimientoCuentaEntity = {
        idMov,
        idCliente,
        clienteNombre: nombreCompleto,
        clienteTelefono: telLimpio || null,
        idSuc: data.idSuc,
        idEmp: data.idEmp,
        empleadoNombre: data.empleadoNombre || 'Sistema',
        tipo: 'CARGO',
        monto: deudaIni,
        saldoAnterior: 0,
        saldoNuevo: deudaIni,
        idVenta: null,
        concepto: 'Saldo inicial / Deuda previa registrada',
        fechaHora: now,
        fecha: now.slice(0, 10),
        createdAt: now,
      };

      transactItems.push({
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.movimientoCuenta(idCliente, idMov),
            GSI1PK: `SUC#${data.idSuc}#FIADOS`,
            GSI1SK: `${now}#MOV#${idMov}`,
            ...movInicial,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });
    }

    validarLimiteTransaccion(transactItems);
    await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    return item;
  }
}

export const fiadoRepository = new FiadoRepository();
