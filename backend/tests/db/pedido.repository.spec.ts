import { PutCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { docClient } from '../../src/db/dynamo.client';
import { PedidoRepository } from '../../src/db/repositories/pedido.repository';
import type { PedidoClienteEntity } from '../../src/modules/pedidos/pedido.types';

function pedido(overrides: Partial<PedidoClienteEntity> = {}): PedidoClienteEntity {
  return {
    idPedido: 15,
    idCliente: 3,
    idSuc: 1,
    totalPedido: 40,
    estado: 'PENDIENTE_PAGO',
    metodoPago: 'TRANSFERENCIA',
    fechaCreacion: '2026-09-19T10:00:00.000Z',
    fechaLimitePago: '2020-01-01T00:00:00.000Z',
    detalles: [{ idPro: 1, nombrePro: 'Sabritas', cantidad: 2, precioUnitario: 20, subtotal: 40 }],
    ...overrides,
  };
}

describe('PedidoRepository (limpieza e idempotencia)', () => {
  let repo: PedidoRepository;

  beforeEach(() => {
    repo = new PedidoRepository();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('expirarPedido usa condición atómica de estado/fecha y restaura stock una sola vez', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValue({});
    jest.spyOn(repo, 'getPedidoById').mockResolvedValueOnce(pedido());

    const result = await repo.expirarPedido(3, 15);
    expect(result?.estado).toBe('EXPIRADO');

    const command = sendSpy.mock.calls[0][0] as TransactWriteCommand;
    const items = command.input.TransactItems || [];
    expect(items).toHaveLength(2);
    const estadoPut = items[0].Put;
    expect(estadoPut?.ConditionExpression).toContain('estado IN (:pendientePago, :pendiente, :rechazado)');
    expect(estadoPut?.ConditionExpression).toContain('fechaLimitePago <= :ahora');
    expect(estadoPut?.Item?.GSI1SK).toBe('EXPIRADO#2026-09-19T10:00:00.000Z');
    expect(estadoPut?.Item?.PK).toBe('CLI#3');
    expect(estadoPut?.Item?.SK).toBe('PEDIDO#15');
    const stockUpdate = items[1].Update;
    expect(stockUpdate?.UpdateExpression).toBe('ADD existenciaPro :cant');
    expect(stockUpdate?.ExpressionAttributeValues?.[':cant']).toBe(2);

    // Si ya está EXPIRADO no vuelve a escribir ni restaurar stock
    jest.spyOn(repo, 'getPedidoById').mockResolvedValueOnce(pedido({ estado: 'EXPIRADO' }));
    const repetido = await repo.expirarPedido(3, 15);
    expect(repetido?.estado).toBe('EXPIRADO');
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });

  it('listPedidosExpirados consulta por prefijos de estado con filtro de vencimiento y límite acotado', async () => {
    const sendSpy = jest
      .spyOn(docClient as any, 'send')
      .mockResolvedValueOnce({ Items: [pedido({ idPedido: 2, fechaLimitePago: '2020-01-02T00:00:00.000Z' })] })
      .mockResolvedValueOnce({ Items: [] })
      .mockResolvedValueOnce({ Items: [pedido({ idPedido: 1, fechaLimitePago: '2020-01-01T00:00:00.000Z' })] });

    const candidatos = await repo.listPedidosExpirados(1, '2026-09-19T00:00:00.000Z', 25);
    expect(candidatos.map((c) => c.idPedido)).toEqual([1, 2]);
    expect(sendSpy).toHaveBeenCalledTimes(3);

    const primerQuery = sendSpy.mock.calls[0][0] as QueryCommand;
    expect(primerQuery.input.IndexName).toBe('GSI1');
    expect(primerQuery.input.Limit).toBe(25);
    expect(primerQuery.input.KeyConditionExpression).toContain('begins_with(GSI1SK, :estadoPrefix)');
    expect(primerQuery.input.FilterExpression).toBe('attribute_exists(fechaLimitePago) AND fechaLimitePago <= :ahora');
  });

  it('updateEstado aplica condición de estado esperado y mapea conflicto a 409', async () => {
    jest.spyOn(repo, 'getPedidoById').mockResolvedValueOnce(pedido({ estado: 'PAGADO' }));
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({});
    const actualizado = await repo.updateEstado(3, 15, 'LISTO', 'PAGADO');
    expect(actualizado?.estado).toBe('LISTO');
    const input = (sendSpy.mock.calls[0][0] as PutCommand).input;
    expect(input.ConditionExpression).toContain('estado = :estadoEsperado');
    expect(input.ExpressionAttributeValues).toEqual({ ':estadoEsperado': 'PAGADO' });

    const conflict = new Error('conflict');
    conflict.name = 'ConditionalCheckFailedException';
    jest.spyOn(repo, 'getPedidoById').mockResolvedValueOnce(pedido({ estado: 'PAGADO' }));
    jest.spyOn(docClient as any, 'send').mockRejectedValueOnce(conflict);
    await expect(repo.updateEstado(3, 15, 'LISTO', 'PAGADO')).rejects.toMatchObject({ status: 409 });
  });
});
