import { TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { TABLE_NAME, docClient } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import {
  BaseDynamoRepository,
  sinAtributosTecnicos,
  validarLimiteTransaccion,
  type ItemTransaccion,
} from '../base.repository';
import { errorFuncional } from '../../utils/formatters';
import { aCentavos, deCentavos } from '../../utils/money';
import {
  DOMINIO_CORREO_PLACEHOLDER,
  esCorreoPlaceholder,
  normalizarCorreo,
  normalizarTelefono,
  nombreCompletoCliente,
} from '../../utils/clientes';

export interface ClienteRegistroEntity {
  idCliente: number;
  nombreCliente: string;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
  correoCliente?: string | null;
  googleSub?: string | null;
  fotoPerfil?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  notas?: string | null;
  saldoDeudor?: number;
  limiteCredito?: number | null;
  ultimoCargo?: string | null;
  ultimoAbono?: string | null;
  estadoCliente?: boolean;
  fechaRegistro?: string | null;
  ultimoAcceso?: string | null;
  createdAt?: string;
  updatedAt?: string | null;
}

export interface CrearClienteRegistroInput {
  nombreCliente: string;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
  telefono: string;
  correoCliente?: string | null;
  limiteCredito?: number | null;
  deudaInicial?: number | null;
  direccion?: string | null;
  notas?: string | null;
  idSuc: number;
  idEmp?: number | null;
  empleadoNombre?: string | null;
}

export interface ActualizarClienteRegistroInput {
  nombreCliente: string;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
  telefono: string;
  correoCliente?: string | null;
  limiteCredito?: number | null;
  direccion?: string | null;
  notas?: string | null;
}

export interface IClienteRepository {
  listarClientes(): Promise<ClienteRegistroEntity[]>;
  obtenerClientePorId(idCliente: number): Promise<ClienteRegistroEntity | null>;
  crearCliente(data: CrearClienteRegistroInput): Promise<ClienteRegistroEntity>;
  actualizarCliente(idCliente: number, data: ActualizarClienteRegistroInput): Promise<ClienteRegistroEntity | null>;
  cambiarEstadoCliente(idCliente: number, estado: boolean): Promise<ClienteRegistroEntity | null>;
}

function esCancelacionTransaccion(error: unknown): boolean {
  return error instanceof Error && error.name === 'TransactionCanceledException';
}

function normalizarLimiteCredito(valor: number | null | undefined): number | null {
  if (valor === null || valor === undefined) return null;
  const centavos = aCentavos(valor);
  if (centavos === null || centavos < 0) return null;
  return deCentavos(centavos);
}

function gsi2PkCliente(cliente: Pick<ClienteRegistroEntity, 'googleSub' | 'correoCliente' | 'telefono'>): string {
  if (cliente.googleSub) return `GOOGLE#${cliente.googleSub}`;
  const correo = normalizarCorreo(cliente.correoCliente);
  if (correo && !esCorreoPlaceholder(correo)) return `EMAIL#${correo}`;
  return `TEL#${normalizarTelefono(cliente.telefono)}`;
}

function itemClienteParaPut(cliente: ClienteRegistroEntity): Record<string, unknown> {
  return {
    ...sinAtributosTecnicos(cliente),
    ...Keys.cliente(cliente.idCliente),
    GSI1PK: 'CLIENTES',
    GSI1SK: nombreCompletoCliente(cliente),
    GSI2PK: gsi2PkCliente(cliente),
    GSI2SK: `CLI#${cliente.idCliente}`,
  };
}

export class ClienteRepository extends BaseDynamoRepository<ClienteRegistroEntity> implements IClienteRepository {
  async listarClientes(): Promise<ClienteRegistroEntity[]> {
    const clientes = await this.queryAll('GSI1PK = :pk', { ':pk': 'CLIENTES' }, { indexName: 'GSI1' });
    return clientes.sort((a, b) =>
      nombreCompletoCliente(a).localeCompare(nombreCompletoCliente(b), 'es', { sensitivity: 'base' }),
    );
  }

  async obtenerClientePorId(idCliente: number): Promise<ClienteRegistroEntity | null> {
    return this.getByKey(Keys.cliente(idCliente), true);
  }

  async crearCliente(data: CrearClienteRegistroInput): Promise<ClienteRegistroEntity> {
    const nombre = (data.nombreCliente || '').trim();
    const telefono = normalizarTelefono(data.telefono);
    if (!nombre) throw errorFuncional('El nombre del cliente es obligatorio', 400);
    if (!telefono) throw errorFuncional('El teléfono del cliente es obligatorio', 400);

    const idCliente = await getNextSequence('cliente', 4);
    const now = new Date().toISOString();
    const correoNormalizado = normalizarCorreo(data.correoCliente);
    const correoReal = correoNormalizado && !esCorreoPlaceholder(correoNormalizado) ? correoNormalizado : null;
    const deudaCentavos = Math.max(0, aCentavos(data.deudaInicial ?? 0) ?? 0);
    const deudaInicial = deCentavos(deudaCentavos);

    const item: ClienteRegistroEntity = {
      idCliente,
      nombreCliente: nombre,
      apellidoPatCliente: (data.apellidoPatCliente || '').trim() || null,
      apellidoMatCliente: (data.apellidoMatCliente || '').trim() || null,
      correoCliente: correoReal || `vecino_${idCliente}@${DOMINIO_CORREO_PLACEHOLDER}`,
      googleSub: null,
      fotoPerfil: null,
      telefono,
      direccion: (data.direccion || '').trim() || null,
      notas: (data.notas || '').trim() || null,
      saldoDeudor: deudaInicial,
      limiteCredito: normalizarLimiteCredito(data.limiteCredito),
      ultimoCargo: deudaInicial > 0 ? now : null,
      ultimoAbono: null,
      estadoCliente: true,
      fechaRegistro: now,
      ultimoAcceso: null,
      createdAt: now,
      updatedAt: now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: this.tableName,
          Item: itemClienteParaPut(item),
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    if (correoReal) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `UNIQUE_EMAIL#${correoReal}`,
            SK: 'EMAIL',
            tipo: 'CLIENTE',
            idCliente,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });
    }

    if (deudaCentavos > 0) {
      const idMov = await getNextSequence('movimientoCuenta', 1);
      const nombreCompleto = nombreCompletoCliente(item);
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.movimientoCuenta(idCliente, idMov),
            GSI1PK: `SUC#${data.idSuc}#FIADOS`,
            GSI1SK: `${now}#MOV#${idMov}`,
            idMov,
            idCliente,
            clienteNombre: nombreCompleto,
            clienteTelefono: telefono || null,
            idSuc: data.idSuc,
            idEmp: data.idEmp || 0,
            empleadoNombre: data.empleadoNombre || 'Sistema',
            tipo: 'CARGO',
            monto: deudaInicial,
            saldoAnterior: 0,
            saldoNuevo: deudaInicial,
            idVenta: null,
            concepto: 'Saldo inicial / Deuda previa registrada',
            fechaHora: now,
            fecha: now.slice(0, 10),
            createdAt: now,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });
    }

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
      return item;
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        if (correoReal) {
          throw errorFuncional('El correo electrónico ya está registrado por otro cliente o empleado', 409);
        }
        throw errorFuncional('No fue posible registrar al cliente. Intenta nuevamente.', 409);
      }
      throw error;
    }
  }

  async actualizarCliente(
    idCliente: number,
    data: ActualizarClienteRegistroInput,
  ): Promise<ClienteRegistroEntity | null> {
    const existing = await this.obtenerClientePorId(idCliente);
    if (!existing) return null;

    const now = new Date().toISOString();
    const oldEmail = normalizarCorreo(existing.correoCliente);
    const oldEmailReal = oldEmail && !esCorreoPlaceholder(oldEmail) ? oldEmail : null;
    const normalizedNewEmail = normalizarCorreo(data.correoCliente);
    const newEmailReal = normalizedNewEmail && !esCorreoPlaceholder(normalizedNewEmail) ? normalizedNewEmail : null;
    const storedEmail =
      newEmailReal ||
      (oldEmail && esCorreoPlaceholder(oldEmail) ? oldEmail : `vecino_${idCliente}@${DOMINIO_CORREO_PLACEHOLDER}`);

    const updated: ClienteRegistroEntity = {
      ...existing,
      nombreCliente: (data.nombreCliente || '').trim(),
      apellidoPatCliente: (data.apellidoPatCliente || '').trim() || null,
      apellidoMatCliente: (data.apellidoMatCliente || '').trim() || null,
      correoCliente: storedEmail,
      telefono: normalizarTelefono(data.telefono),
      direccion: (data.direccion || '').trim() || null,
      notas: (data.notas || '').trim() || null,
      limiteCredito: normalizarLimiteCredito(data.limiteCredito),
      updatedAt: now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: this.tableName,
          Item: itemClienteParaPut(updated),
          ConditionExpression: 'attribute_exists(PK)',
        },
      },
    ];

    if (newEmailReal) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `UNIQUE_EMAIL#${newEmailReal}`,
            SK: 'EMAIL',
            tipo: 'CLIENTE',
            idCliente,
          },
          ConditionExpression: 'attribute_not_exists(PK) OR idCliente = :idCliente',
          ExpressionAttributeValues: { ':idCliente': idCliente },
        },
      });
    }

    if (oldEmailReal && oldEmailReal !== newEmailReal) {
      transactItems.push({
        Delete: {
          TableName: this.tableName,
          Key: { PK: `UNIQUE_EMAIL#${oldEmailReal}`, SK: 'EMAIL' },
          ConditionExpression: 'attribute_not_exists(PK) OR idCliente = :idCliente',
          ExpressionAttributeValues: { ':idCliente': idCliente },
        },
      });
    }

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
      return updated;
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        throw errorFuncional(
          'El correo electrónico ya está en uso o el cliente fue modificado. Actualiza e intenta nuevamente.',
          409,
        );
      }
      throw error;
    }
  }

  async cambiarEstadoCliente(idCliente: number, estado: boolean): Promise<ClienteRegistroEntity | null> {
    const now = new Date().toISOString();
    try {
      const res = await docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.cliente(idCliente),
          UpdateExpression: 'SET estadoCliente = :estado, updatedAt = :now',
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeValues: { ':estado': estado, ':now': now },
          ReturnValues: 'ALL_NEW',
        }),
      );
      return (res.Attributes as ClienteRegistroEntity) || null;
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'ConditionalCheckFailedException') return null;
      throw error;
    }
  }
}

export const clienteRepository = new ClienteRepository(TABLE_NAME);
