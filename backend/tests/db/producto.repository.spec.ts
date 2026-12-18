import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { docClient } from '../../src/db/dynamo.client';
import { codificarCursor } from '../../src/db/base.repository';
import { ProductoRepository } from '../../src/db/repositories/producto.repository';

describe('ProductoRepository · paginación pública', () => {
  let repo: ProductoRepository;

  beforeEach(() => {
    repo = new ProductoRepository('tabla-test');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('listProductosPage consulta la tabla principal con límite, filtros y cursor opaco', async () => {
    const cursor = codificarCursor({ PK: 'SUC#1', SK: 'PROD#2' });
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({
      Items: [{ idPro: 2, nombrePro: 'Jugo' }],
      LastEvaluatedKey: { PK: 'SUC#1', SK: 'PROD#2' },
    });

    const pagina = await repo.listProductosPage(1, {
      limit: 2,
      cursor,
      soloActivos: true,
      idMarca: 4,
    });

    expect(pagina.items).toHaveLength(1);
    expect(pagina.hasMore).toBe(true);
    expect(pagina.nextCursor).toBe(codificarCursor({ PK: 'SUC#1', SK: 'PROD#2' }));

    const input = (sendSpy.mock.calls[0][0] as QueryCommand).input;
    expect(input.IndexName).toBeUndefined();
    expect(input.KeyConditionExpression).toContain('begins_with(SK, :skPrefix)');
    expect(input.ExpressionAttributeValues).toMatchObject({
      ':pk': 'SUC#1',
      ':skPrefix': 'PROD#',
      ':inactivo': false,
      ':idMarca': 4,
    });
    expect(input.FilterExpression).toContain('attribute_not_exists(activoPro)');
    expect(input.FilterExpression).toContain('idMarca = :idMarca');
    expect(input.Limit).toBe(2);
    expect(input.ExclusiveStartKey).toEqual({ PK: 'SUC#1', SK: 'PROD#2' });
  });

  it('listProductosPage usa GSI1 cuando se filtra por categoría', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({
      Items: [{ idPro: 1, nombrePro: 'Agua', idCat: 7 }],
    });

    const pagina = await repo.listProductosPage(1, {
      limit: 5,
      soloActivos: true,
      idCat: 7,
    });

    expect(pagina.items).toHaveLength(1);
    expect(pagina.hasMore).toBe(false);
    expect(pagina.nextCursor).toBeNull();

    const input = (sendSpy.mock.calls[0][0] as QueryCommand).input;
    expect(input.IndexName).toBe('GSI1');
    expect(input.KeyConditionExpression).toBe('GSI1PK = :catKey');
    expect(input.ExpressionAttributeValues).toMatchObject({ ':catKey': 'CAT#7#PRODS', ':inactivo': false });
    expect(input.Limit).toBe(5);
  });
});
