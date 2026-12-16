import { idempotencyRepository, IdempotencyRepository } from '../../src/db/repositories/idempotency.repository';
import { docClient } from '../../src/db/dynamo.client';

describe('IdempotencyRepository', () => {
  let repo: IdempotencyRepository;

  beforeEach(() => {
    repo = new IdempotencyRepository();
    jest.clearAllMocks();
  });

  it('debe retornar null si uuid es vacio', async () => {
    const result = await repo.getRecord('', 'VENTA');
    expect(result).toBeNull();
  });

  it('debe consultar GetCommand con la clave de idempotencia', async () => {
    const mockRecord = {
      PK: 'IDEMP#11111111-1111-4111-8111-111111111111',
      SK: 'VENTA',
      uuid: '11111111-1111-4111-8111-111111111111',
      operation: 'VENTA' as const,
      targetId: 10,
      createdAt: new Date().toISOString(),
    };

    jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({
      Item: mockRecord,
    });

    const res = await repo.getRecord('11111111-1111-4111-8111-111111111111', 'VENTA');
    expect(res).toEqual(mockRecord);
  });

  it('debe construir un TransactItem con condition expression attribute_not_exists(PK)', () => {
    const item = repo.buildTransactItem('11111111-1111-4111-8111-111111111111', 'VENTA', 50, {
      idSuc: 1,
      idEmp: 2,
    });

    expect(item).toBeDefined();
    expect(item.Put).toBeDefined();
    if (!item.Put?.Item) throw new Error('TransactItem sin Put.Item');
    const itemData = item.Put.Item as Record<string, unknown>;
    expect(item.Put.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(itemData.PK).toBe('IDEMP#11111111-1111-4111-8111-111111111111');
    expect(itemData.SK).toBe('VENTA');
    expect(itemData.targetId).toBe(50);
    expect(itemData.idSuc).toBe(1);
    expect(itemData.idEmp).toBe(2);
    expect(Number(itemData.ttl)).toBeGreaterThan(0);
  });
});
