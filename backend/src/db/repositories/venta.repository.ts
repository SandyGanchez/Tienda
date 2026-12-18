import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import { errorFuncional, encodeId } from '../../utils/formatters';
import { aCentavos, deCentavos, multiplicarCentavos, porcentajeMargen } from '../../utils/money';
import { idempotencyRepository } from './idempotency.repository';
import {
  BaseDynamoRepository,
  validarLimiteTransaccion,
  type ItemTransaccion,
  type PaginaResultado,
} from '../base.repository';

export interface DetalleVentaItem {
  idPro: number;
  nombrePro: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  costoUnitario?: number;
  ganancia?: number;
  margenPorcentaje?: number;
}

export interface VentaEntity {
  idVenta: number;
  uuidVenta?: string;
  idSuc: number;
  idEmp: number;
  idSesionCaja: number;
  totalVenta: number;
  costoTotal?: number;
  ganancia?: number;
  margenPorcentaje?: number;
  nota?: string | null;
  montoNota?: number | null;
  pagoCon?: number;
  cambio?: number;
  metodoPago: string;
  idCliente?: number | null;
  clienteNombre?: string | null;
  fechaVenta: string;
  detalles: DetalleVentaItem[];
  estadoVenta?: string;
  origen?: string;
  ventaForzada?: boolean;
  idPedido?: number;
  idEmpCancela?: number;
  fechaCancelacion?: string;
  motivoCancelacion?: string;
}

export interface CrearVentaItemInput {
  idPro: number;
  cantidad: number;
  precioUnitario: number;
  costoUnitario?: number;
  nombrePro?: string;
}

export interface CrearVentaInput {
  idSuc: number;
  idEmp: number;
  idSesionCaja: number;
  idCliente?: number | null;
  clienteNombre?: string | null;
  totalVenta: number;
  costoTotal?: number;
  ganancia?: number;
  margenPorcentaje?: number;
  nota?: string | null;
  montoNota?: number | null;
  pagoCon?: number;
  cambio?: number;
  metodoPago?: string;
  uuidVenta?: string;
  forzarVenta?: boolean;
  items: CrearVentaItemInput[];
}

export interface VentaCancelada {
  id: string | null;
  estado: 'CANCELADA';
  fechaCancelacion: string;
  motivoCancelacion: string;
  cajeroCancelaId: string | null;
}

export interface IVentaRepository {
  getVentaByUuid(uuidVenta: string, idSuc: number): Promise<VentaEntity | null>;
  createVenta(data: CrearVentaInput): Promise<VentaEntity>;
  listVentas(idSuc: number, options?: { idSesionCaja?: number; limit?: number }): Promise<VentaEntity[]>;
  getVentaById(idVenta: number, idSuc: number): Promise<VentaEntity | null>;
  cancelarVenta(idVenta: number, idEmp: number, idSuc: number, motivo: string): Promise<VentaCancelada>;
}

function esCancelacionTransaccion(error: unknown): boolean {
  return error instanceof Error && error.name === 'TransactionCanceledException';
}

export class VentaRepository extends BaseDynamoRepository<VentaEntity> implements IVentaRepository {
  async getVentaByUuid(uuidVenta: string, idSuc: number): Promise<VentaEntity | null> {
    const record = await idempotencyRepository.getRecord(uuidVenta, 'VENTA');
    if (!record) return null;
    return this.getVentaById(record.targetId, record.idSuc ?? idSuc);
  }

  async createVenta(data: CrearVentaInput): Promise<VentaEntity> {
    // Si se proporciona uuidVenta, verificar primero si ya existe (idempotencia rápida)
    if (data.uuidVenta) {
      const existente = await this.getVentaByUuid(data.uuidVenta, data.idSuc);
      if (existente) {
        return existente;
      }
    }

    const idVenta = await getNextSequence('venta', 1);
    const now = new Date().toISOString();

    const detalles: DetalleVentaItem[] = data.items.map((i) => {
      const precioCentavos = aCentavos(i.precioUnitario);
      if (precioCentavos === null) {
        throw errorFuncional('El precio unitario del producto no es válido', 400);
      }
      const costoCentavos = aCentavos(i.costoUnitario ?? 0) ?? 0;
      const subtotalCentavos = multiplicarCentavos(precioCentavos, i.cantidad);
      const costoTotalCentavos = multiplicarCentavos(costoCentavos, i.cantidad);
      const gananciaCentavos = subtotalCentavos - costoTotalCentavos;
      return {
        idPro: i.idPro,
        nombrePro: i.nombrePro || `Producto #${i.idPro}`,
        cantidad: i.cantidad,
        precioUnitario: deCentavos(precioCentavos),
        subtotal: deCentavos(subtotalCentavos),
        costoUnitario: deCentavos(costoCentavos),
        ganancia: deCentavos(gananciaCentavos),
        margenPorcentaje: porcentajeMargen(gananciaCentavos, subtotalCentavos),
      };
    });

    const montoNotaCentavos = aCentavos(data.montoNota);
    if (montoNotaCentavos !== null && montoNotaCentavos > 0) {
      detalles.push({
        idPro: 0,
        nombrePro: data.nota ? `Extra: ${data.nota}` : 'Artículo adicional sin código',
        cantidad: 1,
        precioUnitario: deCentavos(montoNotaCentavos),
        subtotal: deCentavos(montoNotaCentavos),
        costoUnitario: 0,
        ganancia: deCentavos(montoNotaCentavos),
        margenPorcentaje: 100,
      });
    }

    const totalVentaCentavos = aCentavos(data.totalVenta);
    if (totalVentaCentavos === null || totalVentaCentavos < 0) {
      throw errorFuncional('El total de la venta no es válido', 400);
    }
    const totalVenta = deCentavos(totalVentaCentavos);

    const ventaItem: VentaEntity = {
      idVenta,
      uuidVenta: data.uuidVenta,
      idSuc: data.idSuc,
      idEmp: data.idEmp,
      idSesionCaja: data.idSesionCaja,
      totalVenta,
      costoTotal: data.costoTotal !== undefined ? deCentavos(aCentavos(data.costoTotal) ?? 0) : undefined,
      ganancia: data.ganancia !== undefined ? deCentavos(aCentavos(data.ganancia) ?? 0) : undefined,
      margenPorcentaje: data.margenPorcentaje,
      nota: data.nota || null,
      montoNota: montoNotaCentavos !== null && montoNotaCentavos > 0 ? deCentavos(montoNotaCentavos) : null,
      pagoCon: data.pagoCon !== undefined ? deCentavos(aCentavos(data.pagoCon) ?? 0) : undefined,
      cambio: data.cambio !== undefined ? deCentavos(aCentavos(data.cambio) ?? 0) : undefined,
      metodoPago: (data.metodoPago || 'EFECTIVO').toUpperCase(),
      idCliente: data.idCliente ?? null,
      clienteNombre: data.clienteNombre || null,
      estadoVenta: 'COMPLETADA',
      origen: 'POS',
      fechaVenta: now,
      detalles,
      ...(data.forzarVenta ? { ventaForzada: true } : {}),
    };

    const metodoPago = ventaItem.metodoPago.toUpperCase();

    let updateCajaExpr = 'ADD totalVentas :monto, numeroVentas :uno';
    const exprCajaValues: Record<string, number> = {
      ':monto': totalVenta,
      ':uno': 1,
    };

    if (metodoPago === 'EFECTIVO') {
      updateCajaExpr += ', totalEfectivo :montoEf';
      exprCajaValues[':montoEf'] = totalVenta;
    } else if (metodoPago === 'TARJETA') {
      updateCajaExpr += ', totalTarjeta :montoTar';
      exprCajaValues[':montoTar'] = totalVenta;
    } else if (metodoPago === 'TRANSFERENCIA') {
      updateCajaExpr += ', totalTransferencia :montoTrans';
      exprCajaValues[':montoTrans'] = totalVenta;
    } else if (metodoPago === 'FIADO') {
      updateCajaExpr += ', totalFiado :montoFiado';
      exprCajaValues[':montoFiado'] = totalVenta;
    }

    // Construir Transacción Atómica
    const transactItems: ItemTransaccion[] = [
      // 1. Insertar registro de venta
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.venta(data.idSuc, idVenta),
            GSI1PK: `SESION#${data.idSesionCaja}#VENTAS`,
            GSI1SK: now,
            ...ventaItem,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      // 2. Incrementar totales de la sesión de caja atómicamente (solo si sigue abierta)
      {
        Update: {
          TableName: TABLE_NAME,
          Key: Keys.sesionCaja(data.idSuc, data.idSesionCaja),
          UpdateExpression: updateCajaExpr,
          ConditionExpression: 'attribute_exists(PK) AND estado = :abierta',
          ExpressionAttributeValues: {
            ...exprCajaValues,
            ':abierta': 'ABIERTA',
          },
        },
      },
      // 3. Decrementar existencias de cada producto con condición atómica de stock
      ...data.items.map((item) => ({
        Update: {
          TableName: TABLE_NAME,
          Key: Keys.producto(data.idSuc, item.idPro),
          UpdateExpression: 'ADD existenciaPro :negCant',
          ConditionExpression: 'attribute_exists(PK) AND existenciaPro >= :cant',
          ExpressionAttributeValues: {
            ':negCant': -item.cantidad,
            ':cant': item.cantidad,
          },
        },
      })),
    ];

    // Si la venta fue a crédito (FIADO), registrar cargo en la cuenta del cliente
    if (metodoPago === 'FIADO' && data.idCliente) {
      const idMov = await getNextSequence('movimientoCuenta', 1);
      transactItems.push(
        {
          Update: {
            TableName: TABLE_NAME,
            Key: Keys.cliente(data.idCliente),
            UpdateExpression: 'SET saldoDeudor = if_not_exists(saldoDeudor, :cero) + :monto, ultimoCargo = :ahora',
            ConditionExpression: 'attribute_exists(PK)',
            ExpressionAttributeValues: {
              ':monto': totalVenta,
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
              idMov,
              idCliente: data.idCliente,
              clienteNombre: data.clienteNombre || 'Cliente',
              idSuc: data.idSuc,
              idEmp: data.idEmp,
              tipo: 'CARGO',
              monto: totalVenta,
              idVenta,
              concepto: `Compra a crédito - Folio #${idVenta}`,
              fechaHora: now,
              fecha: now.slice(0, 10),
              createdAt: now,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      );
    }

    // 4. Bloqueo de idempotencia atómico dentro de la misma transacción
    if (data.uuidVenta) {
      transactItems.push(
        idempotencyRepository.buildTransactItem(data.uuidVenta, 'VENTA', idVenta, {
          idSuc: data.idSuc,
          idEmp: data.idEmp,
        }),
      );
    }

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(
        new TransactWriteCommand({
          TransactItems: transactItems,
        }),
      );
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        // Si falló por colisión concurrente de idempotencia o stock, recuperar la venta ya creada
        if (data.uuidVenta) {
          const existenteConcurrente = await this.getVentaByUuid(data.uuidVenta, data.idSuc);
          if (existenteConcurrente) {
            return existenteConcurrente;
          }
        }
        throw errorFuncional(
          'No se pudo procesar la venta. Verifique que haya existencias suficientes de todos los productos.',
          400,
        );
      }
      throw error;
    }

    return ventaItem;
  }

  async listVentas(idSuc: number, options?: { idSesionCaja?: number; limit?: number }): Promise<VentaEntity[]> {
    if (options?.idSesionCaja) {
      const keyCondition = 'GSI1PK = :sesionKey';
      const values = { ':sesionKey': `SESION#${options.idSesionCaja}#VENTAS` };
      if (options.limit) {
        const pagina: PaginaResultado<VentaEntity> = await this.queryPage(keyCondition, values, {
          indexName: 'GSI1',
          scanIndexForward: false,
          limit: options.limit,
        });
        return pagina.items;
      }
      return this.queryAll(keyCondition, values, { indexName: 'GSI1', scanIndexForward: false });
    }

    const keyCondition = 'PK = :pk AND begins_with(SK, :skPrefix)';
    const values = {
      ':pk': `SUC#${idSuc}`,
      ':skPrefix': 'VENTA#',
    };
    if (options?.limit) {
      const pagina = await this.queryPage(keyCondition, values, {
        scanIndexForward: false,
        consistentRead: true,
        limit: options.limit,
      });
      return pagina.items;
    }
    return this.queryAll(keyCondition, values, {
      scanIndexForward: false,
      consistentRead: true,
    });
  }

  async getVentaById(idVenta: number, idSuc: number): Promise<VentaEntity | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: Keys.venta(idSuc, idVenta),
        ConsistentRead: true,
      }),
    );
    return (res.Item as VentaEntity) || null;
  }

  async cancelarVenta(idVenta: number, idEmp: number, idSuc: number, motivo: string): Promise<VentaCancelada> {
    const venta = await this.getVentaById(idVenta, idSuc);
    if (!venta) {
      throw errorFuncional('Venta no encontrada', 404);
    }
    if (venta.estadoVenta === 'CANCELADA') {
      throw errorFuncional('La venta ya fue cancelada.', 409);
    }
    if (venta.estadoVenta && venta.estadoVenta !== 'COMPLETADA') {
      throw errorFuncional('La venta no se encuentra en un estado cancelable.', 409);
    }
    if (!venta.detalles || !venta.detalles.length) {
      throw errorFuncional('La venta no contiene detalles para restaurar.', 409);
    }

    const ahora = new Date().toISOString();
    const transactItems: ItemTransaccion[] = [
      {
        Update: {
          TableName: TABLE_NAME,
          Key: Keys.venta(idSuc, idVenta),
          UpdateExpression:
            'SET estadoVenta = :cancelada, fechaCancelacion = :ahora, motivoCancelacion = :motivo, idEmpCancela = :idEmp',
          ConditionExpression:
            'attribute_exists(PK) AND (attribute_not_exists(estadoVenta) OR estadoVenta = :completada)',
          ExpressionAttributeValues: {
            ':cancelada': 'CANCELADA',
            ':ahora': ahora,
            ':motivo': motivo,
            ':idEmp': idEmp,
            ':completada': 'COMPLETADA',
          },
        },
      },
      ...venta.detalles
        .filter((item) => Number(item.idPro || 0) > 0)
        .map((item) => ({
          Update: {
            TableName: TABLE_NAME,
            Key: Keys.producto(idSuc, item.idPro),
            UpdateExpression: 'ADD existenciaPro :cant',
            ConditionExpression: 'attribute_exists(PK)',
            ExpressionAttributeValues: {
              ':cant': item.cantidad,
            },
          },
        })),
    ];

    const metodo = (venta.metodoPago || 'EFECTIVO').toUpperCase();
    const totalVentaCentavos = aCentavos(venta.totalVenta) ?? 0;
    const totalVentaNum = deCentavos(totalVentaCentavos);

    if (metodo === 'FIADO' && venta.idCliente) {
      const idMov = await getNextSequence('movimientoCuenta', 1);
      transactItems.push(
        {
          Update: {
            TableName: TABLE_NAME,
            Key: Keys.cliente(venta.idCliente),
            UpdateExpression: 'SET saldoDeudor = if_not_exists(saldoDeudor, :cero) - :monto, ultimoAbono = :ahora',
            ConditionExpression: 'attribute_exists(PK)',
            ExpressionAttributeValues: {
              ':monto': totalVentaNum,
              ':cero': 0,
              ':ahora': ahora,
            },
          },
        },
        {
          Put: {
            TableName: TABLE_NAME,
            Item: {
              ...Keys.movimientoCuenta(venta.idCliente, idMov),
              GSI1PK: `SUC#${idSuc}#FIADOS`,
              GSI1SK: `${ahora}#MOV#${idMov}`,
              idMov,
              idCliente: venta.idCliente,
              clienteNombre: venta.clienteNombre || 'Cliente',
              idSuc,
              idEmp,
              tipo: 'ABONO',
              monto: totalVentaNum,
              idVenta,
              concepto: `Cancelación de compra a crédito - Folio #${idVenta}`,
              fechaHora: ahora,
              fecha: ahora.slice(0, 10),
              createdAt: ahora,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      );
    }

    if (venta.idSesionCaja && totalVentaCentavos > 0) {
      const totalVentaNeg = deCentavos(-totalVentaCentavos);

      let updateCancelExpr = 'ADD totalVentas :negTotal, numeroVentas :negUno';
      const cancelValues: Record<string, number> = {
        ':negTotal': totalVentaNeg,
        ':negUno': -1,
      };

      if (metodo === 'EFECTIVO') {
        updateCancelExpr += ', totalEfectivo :negEf';
        cancelValues[':negEf'] = totalVentaNeg;
      } else if (metodo === 'TARJETA') {
        updateCancelExpr += ', totalTarjeta :negTar';
        cancelValues[':negTar'] = totalVentaNeg;
      } else if (metodo === 'TRANSFERENCIA') {
        updateCancelExpr += ', totalTransferencia :negTrans';
        cancelValues[':negTrans'] = totalVentaNeg;
      } else if (metodo === 'FIADO') {
        updateCancelExpr += ', totalFiado :negFiado';
        cancelValues[':negFiado'] = totalVentaNeg;
      }

      transactItems.push({
        Update: {
          TableName: TABLE_NAME,
          Key: Keys.sesionCaja(idSuc, venta.idSesionCaja),
          UpdateExpression: updateCancelExpr,
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeValues: cancelValues,
        },
      });
    }

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        const refreshed = await this.getVentaById(idVenta, idSuc);
        if (refreshed?.estadoVenta === 'CANCELADA') {
          throw errorFuncional('La venta ya fue cancelada previamente.', 409);
        }
        throw errorFuncional('La venta ya no se encuentra en un estado cancelable.', 409);
      }
      throw error;
    }

    return {
      id: encodeId(idVenta),
      estado: 'CANCELADA',
      fechaCancelacion: ahora,
      motivoCancelacion: motivo,
      cajeroCancelaId: encodeId(idEmp),
    };
  }
}

export const ventaRepository = new VentaRepository();
