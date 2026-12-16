import { GetCommand, PutCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import { errorFuncional } from '../../errors/app-error';
import { idempotencyRepository } from './idempotency.repository';
import {
  queryAllDynamo,
  queryPageDynamo,
  sinAtributosTecnicos,
  validarLimiteTransaccion,
  type ItemTransaccion,
  type PaginaResultado,
} from '../base.repository';
import type {
  CrearPedidoInput,
  DetallePedidoItem,
  EstadoPedido,
  PedidoClienteEntity,
} from '../../modules/pedidos/pedido.types';

export type { DetallePedidoItem, PedidoClienteEntity };

export interface IPedidoRepository {
  getPedidoByUuid(uuidPedido: string, idCliente?: number): Promise<PedidoClienteEntity | null>;
  createPedido(data: CrearPedidoInput): Promise<PedidoClienteEntity>;
  listPedidosCliente(idCliente: number): Promise<PedidoClienteEntity[]>;
  listPedidosAdmin(idSuc: number, options?: { limit?: number }): Promise<PedidoClienteEntity[]>;
  listPedidosExpirados(idSuc: number, ahoraIso: string, limite: number): Promise<PedidoClienteEntity[]>;
  getPedidoById(idCliente: number, idPedido: number): Promise<PedidoClienteEntity | null>;
  updateEstado(
    idCliente: number,
    idPedido: number,
    nuevoEstado: EstadoPedido,
    estadoEsperado?: EstadoPedido,
  ): Promise<PedidoClienteEntity | null>;
  updateComprobante(
    idCliente: number,
    idPedido: number,
    data: {
      comprobanteRuta: string;
      comprobanteUrl?: string;
      comprobanteMime: string;
      comprobanteNombre: string;
      fechaComprobante: string;
      estado: EstadoPedido;
    },
  ): Promise<PedidoClienteEntity | null>;
  cancelarPedido(
    idCliente: number,
    idPedido: number,
    idEmp?: number,
    motivo?: string,
  ): Promise<PedidoClienteEntity | null>;
  rechazarPedido(
    idCliente: number,
    idPedido: number,
    idEmp: number,
    motivo: string,
  ): Promise<PedidoClienteEntity | null>;
  aprobarPedido(
    idCliente: number,
    idPedido: number,
    idEmp: number,
    idVentaInput?: number,
  ): Promise<PedidoClienteEntity | null>;
  expirarPedido(idCliente: number, idPedido: number): Promise<PedidoClienteEntity | null>;
}

const ESTADOS_EXPIRABLES: EstadoPedido[] = ['PENDIENTE_PAGO', 'PENDIENTE', 'RECHAZADO'];

function esCancelacionTransaccion(error: unknown): boolean {
  return error instanceof Error && error.name === 'TransactionCanceledException';
}

function esCondicionalFallida(error: unknown): boolean {
  return error instanceof Error && error.name === 'ConditionalCheckFailedException';
}

export class PedidoRepository implements IPedidoRepository {
  async getPedidoByUuid(uuidPedido: string, idCliente?: number): Promise<PedidoClienteEntity | null> {
    const record = await idempotencyRepository.getRecord(uuidPedido, 'PEDIDO');
    if (!record) return null;
    const cliente = record.idCliente ?? idCliente;
    if (!cliente) return null;
    return this.getPedidoById(cliente, record.targetId);
  }

  async createPedido(data: CrearPedidoInput): Promise<PedidoClienteEntity> {
    if (data.uuidPedido) {
      const existente = await this.getPedidoByUuid(data.uuidPedido, data.idCliente);
      if (existente) {
        return existente;
      }
    }

    const idPedido = await getNextSequence('pedidoCliente', 1);
    const now = new Date().toISOString();

    const detalles: DetallePedidoItem[] = data.items.map((i) => ({
      idPro: i.idPro,
      nombrePro: i.nombrePro || `Producto #${i.idPro}`,
      cantidad: i.cantidad,
      precioUnitario: i.precioUnitario,
      subtotal: Number((i.cantidad * i.precioUnitario).toFixed(2)),
      imagenPro: i.imagenPro || null,
    }));

    const pedido: PedidoClienteEntity = {
      idPedido,
      uuidPedido: data.uuidPedido,
      idCliente: data.idCliente,
      idSuc: data.idSuc,
      clienteNombre: data.clienteNombre,
      clienteCorreo: data.clienteCorreo,
      clienteTelefono: data.clienteTelefono,
      totalPedido: data.totalPedido,
      estado: 'PENDIENTE_PAGO',
      metodoPago: data.metodoPago || 'TRANSFERENCIA',
      fechaLimitePago: data.fechaLimitePago || null,
      comprobanteUrl: data.comprobanteUrl || null,
      fechaCreacion: now,
      detalles,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.pedidoCliente(data.idCliente, idPedido),
            GSI1PK: `SUC#${data.idSuc}#PEDIDOS`,
            GSI1SK: `${pedido.estado}#${now}`,
            ...pedido,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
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

    if (data.uuidPedido) {
      transactItems.push(
        idempotencyRepository.buildTransactItem(data.uuidPedido, 'PEDIDO', idPedido, {
          idSuc: data.idSuc,
          idCliente: data.idCliente,
        }),
      );
    }

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
      return pedido;
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        if (data.uuidPedido) {
          const existenteConcurrente = await this.getPedidoByUuid(data.uuidPedido, data.idCliente);
          if (existenteConcurrente) {
            return existenteConcurrente;
          }
        }
        throw errorFuncional(
          'No se pudo procesar el pedido. Puede que el stock de algún producto se haya agotado o sea insuficiente.',
          409,
        );
      }
      throw error;
    }
  }

  async listPedidosCliente(idCliente: number): Promise<PedidoClienteEntity[]> {
    return queryAllDynamo<PedidoClienteEntity>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      expressionAttributeValues: {
        ':pk': `CLI#${idCliente}`,
        ':skPrefix': 'PEDIDO#',
      },
      scanIndexForward: false,
      consistentRead: true,
    });
  }

  async listPedidosAdmin(idSuc: number, options?: { limit?: number }): Promise<PedidoClienteEntity[]> {
    if (options?.limit) {
      const pagina: PaginaResultado<PedidoClienteEntity> = await queryPageDynamo<PedidoClienteEntity>({
        tableName: TABLE_NAME,
        indexName: 'GSI1',
        keyConditionExpression: 'GSI1PK = :sucKey',
        expressionAttributeValues: {
          ':sucKey': `SUC#${idSuc}#PEDIDOS`,
        },
        scanIndexForward: false,
        limit: options.limit,
      });
      return pagina.items;
    }
    return queryAllDynamo<PedidoClienteEntity>({
      tableName: TABLE_NAME,
      indexName: 'GSI1',
      keyConditionExpression: 'GSI1PK = :sucKey',
      expressionAttributeValues: {
        ':sucKey': `SUC#${idSuc}#PEDIDOS`,
      },
      scanIndexForward: false,
    });
  }

  /**
   * Consulta acotada de candidatos vencidos por estado (GSI1: estado#fechaCreacion).
   * La condición de expiración se filtra por fechaLimitePago <= ahora y luego se
   * confirma atómicamente en expirarPedido.
   */
  async listPedidosExpirados(idSuc: number, ahoraIso: string, limite: number): Promise<PedidoClienteEntity[]> {
    const limiteSeguro = Math.max(1, Math.min(limite, 100));
    const candidatos = new Map<string, PedidoClienteEntity>();

    for (const estado of ESTADOS_EXPIRABLES) {
      const pagina = await queryPageDynamo<PedidoClienteEntity>({
        tableName: TABLE_NAME,
        indexName: 'GSI1',
        keyConditionExpression: 'GSI1PK = :sucKey AND begins_with(GSI1SK, :estadoPrefix)',
        filterExpression: 'attribute_exists(fechaLimitePago) AND fechaLimitePago <= :ahora',
        expressionAttributeValues: {
          ':sucKey': `SUC#${idSuc}#PEDIDOS`,
          ':estadoPrefix': `${estado}#`,
          ':ahora': ahoraIso,
        },
        scanIndexForward: true,
        limit: limiteSeguro,
      });
      for (const pedido of pagina.items) {
        if (ESTADOS_EXPIRABLES.includes(pedido.estado)) {
          candidatos.set(`${pedido.idCliente}#${pedido.idPedido}`, pedido);
        }
      }
    }

    return [...candidatos.values()]
      .sort((a, b) => (a.fechaLimitePago || '').localeCompare(b.fechaLimitePago || ''))
      .slice(0, limiteSeguro);
  }

  async getPedidoById(idCliente: number, idPedido: number): Promise<PedidoClienteEntity | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: Keys.pedidoCliente(idCliente, idPedido),
        ConsistentRead: true,
      }),
    );
    return (res.Item as PedidoClienteEntity) || null;
  }

  async updateEstado(
    idCliente: number,
    idPedido: number,
    nuevoEstado: EstadoPedido,
    estadoEsperado?: EstadoPedido,
  ): Promise<PedidoClienteEntity | null> {
    const existing = await this.getPedidoById(idCliente, idPedido);
    if (!existing) return null;

    const now = new Date().toISOString();
    const updated: PedidoClienteEntity = {
      ...existing,
      estado: nuevoEstado,
      fechaActualizacion: now,
    };

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.pedidoCliente(idCliente, idPedido),
            GSI1PK: `SUC#${existing.idSuc}#PEDIDOS`,
            GSI1SK: `${nuevoEstado}#${existing.fechaCreacion}`,
          },
          ...(estadoEsperado
            ? {
                ConditionExpression: 'attribute_exists(PK) AND estado = :estadoEsperado',
                ExpressionAttributeValues: { ':estadoEsperado': estadoEsperado },
              }
            : { ConditionExpression: 'attribute_exists(PK)' }),
        }),
      );
    } catch (error: unknown) {
      if (esCondicionalFallida(error)) {
        throw errorFuncional('El pedido fue modificado por otra operación. Recarga e intenta nuevamente.', 409);
      }
      throw error;
    }

    return updated;
  }

  async updateComprobante(
    idCliente: number,
    idPedido: number,
    data: {
      comprobanteRuta: string;
      comprobanteUrl?: string;
      comprobanteMime: string;
      comprobanteNombre: string;
      fechaComprobante: string;
      estado: EstadoPedido;
    },
  ): Promise<PedidoClienteEntity | null> {
    const existing = await this.getPedidoById(idCliente, idPedido);
    if (!existing) return null;

    const now = new Date().toISOString();
    const updated: PedidoClienteEntity = {
      ...existing,
      comprobanteRuta: data.comprobanteRuta,
      comprobanteUrl: data.comprobanteUrl || data.comprobanteRuta,
      comprobanteMime: data.comprobanteMime,
      comprobanteNombre: data.comprobanteNombre,
      fechaComprobante: data.fechaComprobante,
      estado: data.estado,
      motivoRechazo: null,
      fechaActualizacion: now,
    };

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.pedidoCliente(idCliente, idPedido),
            GSI1PK: `SUC#${existing.idSuc}#PEDIDOS`,
            GSI1SK: `${data.estado}#${existing.fechaCreacion}`,
          },
          ConditionExpression: 'attribute_exists(PK)',
        }),
      );
    } catch (error: unknown) {
      if (esCondicionalFallida(error)) {
        throw errorFuncional('El pedido fue modificado por otra operación. Recarga e intenta nuevamente.', 409);
      }
      throw error;
    }

    return updated;
  }

  async cancelarPedido(
    idCliente: number,
    idPedido: number,
    idEmp?: number,
    motivo?: string,
  ): Promise<PedidoClienteEntity | null> {
    const existing = await this.getPedidoById(idCliente, idPedido);
    if (!existing) return null;
    if (existing.estado === 'CANCELADO') return existing;

    const now = new Date().toISOString();
    const updated: PedidoClienteEntity = {
      ...existing,
      estado: 'CANCELADO',
      fechaActualizacion: now,
      ...(motivo ? { motivoCancelacion: motivo, motivoRechazo: motivo } : {}),
      ...(idEmp ? { idEmpCancela: idEmp } : {}),
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.pedidoCliente(idCliente, idPedido),
            GSI1PK: `SUC#${existing.idSuc}#PEDIDOS`,
            GSI1SK: `CANCELADO#${existing.fechaCreacion}`,
          },
          ConditionExpression:
            'attribute_exists(PK) AND estado IN (:pendientePago, :pendiente, :revision, :revisionAlt, :rechazado, :pagado)',
          ExpressionAttributeValues: {
            ':pendientePago': 'PENDIENTE_PAGO',
            ':pendiente': 'PENDIENTE',
            ':revision': 'EN_REVISION',
            ':revisionAlt': 'REVISION_COMPROBANTE',
            ':rechazado': 'RECHAZADO',
            ':pagado': 'PAGADO',
          },
        },
      },
      ...existing.detalles
        .filter((item) => Number(item.idPro || 0) > 0)
        .map((item) => ({
          Update: {
            TableName: TABLE_NAME,
            Key: Keys.producto(existing.idSuc, item.idPro),
            UpdateExpression: 'ADD existenciaPro :cant',
            ConditionExpression: 'attribute_exists(PK)',
            ExpressionAttributeValues: {
              ':cant': item.cantidad,
            },
          },
        })),
    ];

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        const refreshed = await this.getPedidoById(idCliente, idPedido);
        if (refreshed && refreshed.estado === 'CANCELADO') {
          return refreshed;
        }
        throw errorFuncional('El pedido ya no se encuentra en un estado cancelable.', 409);
      }
      throw error;
    }
    return updated;
  }

  async rechazarPedido(
    idCliente: number,
    idPedido: number,
    idEmp: number,
    motivo: string,
  ): Promise<PedidoClienteEntity | null> {
    const existing = await this.getPedidoById(idCliente, idPedido);
    if (!existing) return null;
    if (existing.estado === 'RECHAZADO') return existing;

    const now = new Date().toISOString();
    const updated: PedidoClienteEntity = {
      ...existing,
      estado: 'RECHAZADO',
      idEmpRevisa: idEmp,
      fechaRevision: now,
      motivoRechazo: motivo,
      comprobanteRuta: null,
      comprobanteUrl: null,
      comprobanteMime: null,
      comprobanteNombre: null,
      fechaComprobante: null,
      fechaActualizacion: now,
    };

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.pedidoCliente(idCliente, idPedido),
            GSI1PK: `SUC#${existing.idSuc}#PEDIDOS`,
            GSI1SK: `RECHAZADO#${existing.fechaCreacion}`,
          },
          ConditionExpression:
            'attribute_exists(PK) AND estado IN (:revision, :revisionAlt, :pendientePago, :pendiente)',
          ExpressionAttributeValues: {
            ':revision': 'EN_REVISION',
            ':revisionAlt': 'REVISION_COMPROBANTE',
            ':pendientePago': 'PENDIENTE_PAGO',
            ':pendiente': 'PENDIENTE',
          },
        }),
      );
    } catch (error: unknown) {
      if (esCondicionalFallida(error)) {
        const refreshed = await this.getPedidoById(idCliente, idPedido);
        if (refreshed && refreshed.estado === 'RECHAZADO') {
          return refreshed;
        }
        throw errorFuncional('El pedido ya fue procesado y no puede ser rechazado.', 409);
      }
      throw error;
    }

    return updated;
  }

  async aprobarPedido(
    idCliente: number,
    idPedido: number,
    idEmp: number,
    idVentaInput?: number,
  ): Promise<PedidoClienteEntity | null> {
    const existing = await this.getPedidoById(idCliente, idPedido);
    if (!existing) return null;
    if (existing.estado === 'PAGADO') return existing;

    const idVenta = idVentaInput || existing.idVenta || (await getNextSequence('venta', 1));
    const now = new Date().toISOString();
    const updated: PedidoClienteEntity = {
      ...existing,
      estado: 'PAGADO',
      idEmpRevisa: idEmp,
      fechaRevision: now,
      motivoRechazo: null,
      idVenta,
      fechaActualizacion: now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.pedidoCliente(idCliente, idPedido),
            GSI1PK: `SUC#${existing.idSuc}#PEDIDOS`,
            GSI1SK: `PAGADO#${existing.fechaCreacion}`,
          },
          ConditionExpression:
            'attribute_exists(PK) AND estado IN (:enRevision, :revision, :pendientePago, :pendiente)',
          ExpressionAttributeValues: {
            ':enRevision': 'EN_REVISION',
            ':revision': 'REVISION_COMPROBANTE',
            ':pendientePago': 'PENDIENTE_PAGO',
            ':pendiente': 'PENDIENTE',
          },
        },
      },
    ];

    if (idVenta) {
      transactItems.push({
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.venta(existing.idSuc, idVenta),
            GSI1PK: 'SESION#0#VENTAS',
            GSI1SK: now,
            idVenta,
            idSuc: existing.idSuc,
            idEmp,
            idSesionCaja: 0,
            idPedido: existing.idPedido,
            totalVenta: existing.totalPedido,
            pagoCon: existing.totalPedido,
            cambio: 0,
            metodoPago: 'TRANSFERENCIA',
            estadoVenta: 'COMPLETADA',
            origen: 'ONLINE',
            fechaVenta: now,
            detalles: existing.detalles.map((d) => ({
              idPro: d.idPro,
              nombrePro: d.nombrePro,
              cantidad: d.cantidad,
              precioUnitario: d.precioUnitario,
              subtotal: d.subtotal,
            })),
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });
    }

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        const refreshed = await this.getPedidoById(idCliente, idPedido);
        if (refreshed && refreshed.estado === 'PAGADO') {
          return refreshed;
        }
        throw errorFuncional('El pedido ya fue procesado o no se encuentra pendiente de aprobación.', 409);
      }
      throw error;
    }

    return updated;
  }

  async expirarPedido(idCliente: number, idPedido: number): Promise<PedidoClienteEntity | null> {
    const existing = await this.getPedidoById(idCliente, idPedido);
    if (!existing) return null;
    if (existing.estado === 'EXPIRADO') return existing;
    if (!ESTADOS_EXPIRABLES.includes(existing.estado)) return existing;

    const now = new Date().toISOString();
    const updated: PedidoClienteEntity = {
      ...existing,
      estado: 'EXPIRADO',
      fechaActualizacion: now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.pedidoCliente(idCliente, idPedido),
            GSI1PK: `SUC#${existing.idSuc}#PEDIDOS`,
            GSI1SK: `EXPIRADO#${existing.fechaCreacion}`,
          },
          ConditionExpression:
            'attribute_exists(PK) AND estado IN (:pendientePago, :pendiente, :rechazado) AND fechaLimitePago <= :ahora',
          ExpressionAttributeValues: {
            ':pendientePago': 'PENDIENTE_PAGO',
            ':pendiente': 'PENDIENTE',
            ':rechazado': 'RECHAZADO',
            ':ahora': now,
          },
        },
      },
      ...existing.detalles
        .filter((item) => Number(item.idPro || 0) > 0)
        .map((item) => ({
          Update: {
            TableName: TABLE_NAME,
            Key: Keys.producto(existing.idSuc, item.idPro),
            UpdateExpression: 'ADD existenciaPro :cant',
            ConditionExpression: 'attribute_exists(PK)',
            ExpressionAttributeValues: {
              ':cant': item.cantidad,
            },
          },
        })),
    ];

    validarLimiteTransaccion(transactItems);

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (error: unknown) {
      if (esCancelacionTransaccion(error)) {
        return await this.getPedidoById(idCliente, idPedido);
      }
      throw error;
    }
    return updated;
  }
}

export const pedidoRepository = new PedidoRepository();
