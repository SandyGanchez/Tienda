import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { docClient } from '../../src/db/dynamo.client';
import { VentaRepository, type VentaEntity } from '../../src/db/repositories/venta.repository';
import { idempotencyRepository } from '../../src/db/repositories/idempotency.repository';
import * as dynamoKeys from '../../src/db/dynamo.keys';

function commandError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

function ventaCompletada(overrides: Partial<VentaEntity> = {}): VentaEntity {
  return {
    idVenta: 10,
    idSuc: 1,
    idEmp: 2,
    idSesionCaja: 5,
    totalVenta: 30,
    metodoPago: 'EFECTIVO',
    fechaVenta: '2026-09-19T10:00:00.000Z',
    estadoVenta: 'COMPLETADA',
    detalles: [
      {
        idPro: 1,
        nombrePro: 'Coca Cola',
        cantidad: 2,
        precioUnitario: 15,
        subtotal: 30,
        costoUnitario: 10,
        ganancia: 10,
        margenPorcentaje: 33.3,
      },
    ],
    ...overrides,
  };
}

describe('VentaRepository (integridad transaccional)', () => {
  let repo: VentaRepository;

  beforeEach(() => {
    repo = new VentaRepository();
    jest.spyOn(idempotencyRepository, 'getRecord').mockResolvedValue(null);
    jest.spyOn(dynamoKeys, 'getNextSequence').mockResolvedValue(77);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('crearVenta incluye condición atómica de stock e idempotencia IDEMP#uuid en la misma transacción', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValue({});
    const uuid = '11111111-1111-4111-8111-111111111111';

    const venta = await repo.createVenta({
      idSuc: 1,
      idEmp: 2,
      idSesionCaja: 5,
      uuidVenta: uuid,
      totalVenta: 30,
      metodoPago: 'EFECTIVO',
      items: [{ idPro: 1, cantidad: 2, precioUnitario: 15, costoUnitario: 10, nombrePro: 'Coca Cola' }],
      forzarVenta: true,
    });

    expect(venta.idVenta).toBe(77);
    const command = sendSpy.mock.calls[0][0] as TransactWriteCommand;
    const items = command.input.TransactItems || [];
    expect(items).toHaveLength(4);

    const ventaPut = items[0].Put;
    expect(ventaPut?.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(ventaPut?.Item?.GSI1PK).toBe('SESION#5#VENTAS');

    const cajaUpdate = items[1].Update;
    expect(cajaUpdate?.ConditionExpression).toBe('attribute_exists(PK) AND estado = :abierta');
    expect(cajaUpdate?.UpdateExpression).toContain('totalEfectivo');

    const stockUpdate = items[2].Update;
    expect(stockUpdate?.ConditionExpression).toBe('attribute_exists(PK) AND existenciaPro >= :cant');
    expect(stockUpdate?.UpdateExpression).toBe('ADD existenciaPro :negCant');
    expect(stockUpdate?.ExpressionAttributeValues).toMatchObject({ ':negCant': -2, ':cant': 2 });

    const idempotenciaPut = items[3].Put;
    expect(idempotenciaPut?.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(idempotenciaPut?.Item?.PK).toBe(`IDEMP#${uuid}`);
    expect(idempotenciaPut?.Item?.SK).toBe('VENTA');
  });

  it('recupera la venta existente cuando dos solicitudes concurrentes usan el mismo uuid', async () => {
    const uuid = '22222222-2222-4222-8222-222222222222';
    jest
      .spyOn(docClient as any, 'send')
      .mockRejectedValueOnce(commandError('TransactionCanceledException'))
      .mockResolvedValueOnce({ Item: ventaCompletada({ uuidVenta: uuid }) });
    jest
      .spyOn(idempotencyRepository, 'getRecord')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        PK: `IDEMP#${uuid}`,
        SK: 'VENTA',
        uuid,
        operation: 'VENTA',
        targetId: 10,
        idSuc: 1,
        idEmp: 2,
        createdAt: '2026-09-19T10:00:00.000Z',
      });

    const venta = await repo.createVenta({
      idSuc: 1,
      idEmp: 2,
      idSesionCaja: 5,
      uuidVenta: uuid,
      totalVenta: 30,
      metodoPago: 'EFECTIVO',
      items: [{ idPro: 1, cantidad: 2, precioUnitario: 15, costoUnitario: 10 }],
    });

    expect(venta.idVenta).toBe(10);
  });

  it('cancelarVenta revierte stock y caja atómicamente con condición de estado', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValue({});
    jest.spyOn(repo, 'getVentaById').mockResolvedValueOnce(ventaCompletada());

    const res = await repo.cancelarVenta(10, 9, 1, 'Cobro duplicado');
    expect(res.estado).toBe('CANCELADA');
    const command = sendSpy.mock.calls[0][0] as TransactWriteCommand;
    const items = command.input.TransactItems || [];

    expect(items[0].Update?.ConditionExpression).toContain('estadoVenta = :completada');
    const stockUpdate = items[1].Update;
    expect(stockUpdate?.UpdateExpression).toBe('ADD existenciaPro :cant');
    expect(stockUpdate?.ConditionExpression).toBe('attribute_exists(PK)');
    expect(stockUpdate?.ExpressionAttributeValues?.[':cant']).toBe(2);

    const cajaUpdate = items[2].Update;
    expect(cajaUpdate?.UpdateExpression).toContain('totalVentas :negTotal');
    expect(cajaUpdate?.ExpressionAttributeValues?.[':negTotal']).toBe(-30);
    expect(cajaUpdate?.ConditionExpression).toBe('attribute_exists(PK)');
  });

  it('rechaza doble cancelación secuencial sin volver a restaurar stock', async () => {
    jest.spyOn(repo, 'getVentaById').mockResolvedValueOnce(ventaCompletada());
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({});
    await repo.cancelarVenta(10, 9, 1, 'Motivo');

    jest.spyOn(repo, 'getVentaById').mockResolvedValueOnce(ventaCompletada({ estadoVenta: 'CANCELADA' }));
    await expect(repo.cancelarVenta(10, 9, 1, 'Motivo')).rejects.toMatchObject({ status: 409 });
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });

  it('cancelarVenta concurrente: la transacción perdedora responde 409', async () => {
    const sendSpy = jest
      .spyOn(docClient as any, 'send')
      .mockRejectedValueOnce(commandError('TransactionCanceledException'));
    const getSpy = jest.spyOn(repo, 'getVentaById');
    getSpy.mockResolvedValueOnce(ventaCompletada());
    getSpy.mockResolvedValueOnce(ventaCompletada({ estadoVenta: 'CANCELADA' }));

    await expect(repo.cancelarVenta(10, 9, 1, 'Motivo')).rejects.toMatchObject({ status: 409 });
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });
});
