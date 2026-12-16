import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { docClient } from '../../src/db/dynamo.client';
import {
  BaseDynamoRepository,
  MAX_ELEMENTOS_DEFENSIVO,
  MAX_PAGINAS_DEFENSIVO,
  MAX_PAGINA_DYNAMODB,
  codificarCursor,
  decodificarCursor,
  queryAllDynamo,
  queryPageDynamo,
} from '../../src/db/base.repository';

class TestRepo extends BaseDynamoRepository<{ id: number; nombre: string }> {
  constructor() {
    super('tabla-test');
  }
}

describe('Paginación DynamoDB (queryPage / queryAll)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('queryPage devuelve contrato { items, nextCursor, hasMore } y limita el tamaño de página', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({
      Items: [{ id: 1 }, { id: 2 }],
      LastEvaluatedKey: { PK: 'SUC#1', SK: 'PROD#2' },
    });

    const pagina = await queryPageDynamo<{ id: number }>({
      tableName: 'tabla-test',
      keyConditionExpression: 'PK = :pk',
      expressionAttributeValues: { ':pk': 'SUC#1' },
      limit: 500,
    });

    expect(pagina.items).toHaveLength(2);
    expect(pagina.hasMore).toBe(true);
    expect(pagina.nextCursor).toBe(codificarCursor({ PK: 'SUC#1', SK: 'PROD#2' }));

    const command = sendSpy.mock.calls[0][0] as QueryCommand;
    expect(command.input.Limit).toBe(MAX_PAGINA_DYNAMODB);
    expect(command.input.ExclusiveStartKey).toBeUndefined();
  });

  it('queryPage acepta cursor opaco y lo envía como ExclusiveStartKey', async () => {
    const cursor = codificarCursor({ PK: 'SUC#1', SK: 'PROD#2' });
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({
      Items: [{ id: 3 }],
    });

    const pagina = await queryPageDynamo<{ id: number }>({
      keyConditionExpression: 'PK = :pk',
      expressionAttributeValues: { ':pk': 'SUC#1' },
      limit: 1,
      cursor,
    });

    const exclusiveStartKey = (sendSpy.mock.calls[0][0] as QueryCommand).input.ExclusiveStartKey;
    expect(exclusiveStartKey).toEqual({ PK: 'SUC#1', SK: 'PROD#2' });
    expect(pagina.items).toEqual([{ id: 3 }]);
    expect(pagina.nextCursor).toBeNull();
    expect(pagina.hasMore).toBe(false);
  });

  it('rechaza cursor inválido y límites inválidos con 400 sin consultar DynamoDB', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send');
    await expect(
      queryPageDynamo({
        keyConditionExpression: 'PK = :pk',
        expressionAttributeValues: { ':pk': 'x' },
        cursor: 'no-es-base64-json',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      queryPageDynamo({
        keyConditionExpression: 'PK = :pk',
        expressionAttributeValues: { ':pk': 'x' },
        limit: 0,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('decodificarCursor valida estructura no vacía', () => {
    expect(() => decodificarCursor('')).toThrow('Cursor de paginación no válido');
    expect(() => decodificarCursor(Buffer.from('[]').toString('base64url'))).toThrow('Cursor de paginación no válido');
    expect(decodificarCursor(codificarCursor({ PK: 'A', SK: 'B' }))).toEqual({ PK: 'A', SK: 'B' });
  });

  it('queryAll recorre múltiples páginas con ExclusiveStartKey hasta agotar resultados', async () => {
    const sendSpy = jest
      .spyOn(docClient as any, 'send')
      .mockResolvedValueOnce({
        Items: [{ id: 1 }, { id: 2 }],
        LastEvaluatedKey: { PK: 'A', SK: '2' },
      })
      .mockResolvedValueOnce({
        Items: [{ id: 3 }, { id: 4 }],
        LastEvaluatedKey: { PK: 'A', SK: '4' },
      })
      .mockResolvedValueOnce({
        Items: [{ id: 5 }],
      });

    const items = await queryAllDynamo<{ id: number }>({
      tableName: 'tabla-test',
      keyConditionExpression: 'PK = :pk',
      expressionAttributeValues: { ':pk': 'A' },
      pageSize: 2,
    });

    expect(items.map((i) => i.id)).toEqual([1, 2, 3, 4, 5]);
    expect(sendSpy).toHaveBeenCalledTimes(3);
    expect((sendSpy.mock.calls[0][0] as QueryCommand).input.ExclusiveStartKey).toBeUndefined();
    expect((sendSpy.mock.calls[1][0] as QueryCommand).input.ExclusiveStartKey).toEqual({ PK: 'A', SK: '2' });
    expect((sendSpy.mock.calls[2][0] as QueryCommand).input.ExclusiveStartKey).toEqual({ PK: 'A', SK: '4' });
  });

  it('queryAll lanza error explícito al exceder el tope defensivo en lugar de truncar', async () => {
    let pagina = 0;
    jest.spyOn(docClient as any, 'send').mockImplementation(async () => {
      pagina += 1;
      return {
        Items: [{ id: pagina }],
        LastEvaluatedKey: { PK: 'A', SK: String(pagina) },
      };
    });

    await expect(
      queryAllDynamo({
        keyConditionExpression: 'PK = :pk',
        expressionAttributeValues: { ':pk': 'A' },
        maxItems: 2,
      }),
    ).rejects.toMatchObject({ status: 500 });

    expect(MAX_ELEMENTOS_DEFENSIVO).toBeGreaterThan(0);
    expect(MAX_PAGINAS_DEFENSIVO).toBeGreaterThan(0);
  });

  it('BaseDynamoRepository expone queryItems paginado y queryPage', async () => {
    jest
      .spyOn(docClient as any, 'send')
      .mockResolvedValueOnce({
        Items: [{ id: 1, nombre: 'A' }],
        LastEvaluatedKey: { PK: 'A', SK: '1' },
      })
      .mockResolvedValueOnce({
        Items: [{ id: 2, nombre: 'B' }],
      });
    const repo = new TestRepo();
    const items = await repo.queryItems('PK = :pk', { ':pk': 'A' });
    expect(items).toHaveLength(2);

    jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({
      Items: [{ id: 1, nombre: 'A' }],
      LastEvaluatedKey: { PK: 'A', SK: '1' },
    });
    const page = await repo.queryPage('PK = :pk', { ':pk': 'A' }, { limit: 1 });
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).not.toBeNull();
  });
});
