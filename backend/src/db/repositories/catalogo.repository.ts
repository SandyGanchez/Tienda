import { DeleteCommand, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import { queryAllDynamo, queryPageDynamo, sinAtributosTecnicos } from '../base.repository';

export interface CategoriaEntity {
  idCat: number;
  idSuc: number;
  nombreCat: string;
  descripCat?: string | null;
  activa?: boolean;
}

export interface MarcaEntity {
  idMarca: number;
  idSuc: number;
  nombreMarca: string;
  descripMarca?: string | null;
  activa?: boolean;
}

export interface CargoEntity {
  idCargo: number;
  idSuc: number;
  nombreCargo: string;
  descripcionCargo?: string | null;
}

export interface ICatalogoRepository {
  listCategorias(idSuc: number, options?: { soloActivas?: boolean }): Promise<CategoriaEntity[]>;
  getCategoriaById(idCat: number, idSuc: number): Promise<CategoriaEntity | null>;
  createCategoria(data: { nombreCat: string; descripCat?: string }, idSuc: number): Promise<CategoriaEntity>;
  updateCategoria(
    idCat: number,
    data: { nombreCat?: string; descripCat?: string },
    idSuc: number,
  ): Promise<CategoriaEntity | null>;
  deleteCategoria(idCat: number, idSuc: number): Promise<boolean>;
  listMarcas(idSuc: number, options?: { soloActivas?: boolean }): Promise<MarcaEntity[]>;
  getMarcaById(idMarca: number, idSuc: number): Promise<MarcaEntity | null>;
  createMarca(data: { nombreMarca: string; descripMarca?: string }, idSuc: number): Promise<MarcaEntity>;
  updateMarca(
    idMarca: number,
    data: { nombreMarca?: string; descripMarca?: string },
    idSuc: number,
  ): Promise<MarcaEntity | null>;
  deleteMarca(idMarca: number, idSuc: number): Promise<boolean>;
  listCargos(idSuc: number): Promise<CargoEntity[]>;
}

export class CatalogoRepository implements ICatalogoRepository {
  // CATEGORÍAS
  async listCategorias(idSuc: number, options?: { soloActivas?: boolean }): Promise<CategoriaEntity[]> {
    let items = await queryAllDynamo<CategoriaEntity>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      expressionAttributeValues: {
        ':pk': `SUC#${idSuc}`,
        ':skPrefix': 'CAT#',
      },
      consistentRead: true,
    });
    if (options?.soloActivas) {
      items = items.filter((c) => c.activa !== false);
    }
    return items.sort((a, b) => a.idCat - b.idCat);
  }

  async getCategoriaById(idCat: number, idSuc: number): Promise<CategoriaEntity | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: Keys.categoria(idSuc, idCat),
        ConsistentRead: true,
      }),
    );
    return (res.Item as CategoriaEntity) || null;
  }

  async createCategoria(data: { nombreCat: string; descripCat?: string }, idSuc: number): Promise<CategoriaEntity> {
    const idCat = await getNextSequence('categoria', 5);
    const item: CategoriaEntity = {
      idCat,
      idSuc,
      nombreCat: data.nombreCat,
      descripCat: data.descripCat || null,
    };
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          ...Keys.categoria(idSuc, idCat),
          GSI1PK: 'CATEGORIAS',
          GSI1SK: item.nombreCat,
          ...item,
        },
      }),
    );
    return item;
  }

  async updateCategoria(
    idCat: number,
    data: { nombreCat?: string; descripCat?: string },
    idSuc: number,
  ): Promise<CategoriaEntity | null> {
    const existing = await this.getCategoriaById(idCat, idSuc);
    if (!existing) return null;
    const updated: CategoriaEntity = {
      ...existing,
      nombreCat: data.nombreCat ?? existing.nombreCat,
      descripCat: data.descripCat ?? existing.descripCat,
    };
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          ...sinAtributosTecnicos(updated),
          ...Keys.categoria(idSuc, idCat),
          GSI1PK: 'CATEGORIAS',
          GSI1SK: updated.nombreCat,
        },
      }),
    );
    return updated;
  }

  async deleteCategoria(idCat: number, idSuc: number): Promise<boolean> {
    // ON DELETE RESTRICT: Verificar si existen productos en esta categoría
    const checkProds = await queryPageDynamo<Record<string, unknown>>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'GSI1PK = :catKey',
      expressionAttributeValues: {
        ':catKey': `CAT#${idCat}#PRODS`,
      },
      indexName: 'GSI1',
      limit: 1,
    });
    if (checkProds.items.length > 0) {
      // Borrado lógico: Si contiene productos asociados, desactivar/ocultar para mantener integridad referencial
      await docClient.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: Keys.categoria(idSuc, idCat),
          UpdateExpression: 'SET activa = :inactiva',
          ExpressionAttributeValues: {
            ':inactiva': false,
          },
        }),
      );
      return true;
    }

    await docClient.send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: Keys.categoria(idSuc, idCat),
      }),
    );
    return true;
  }

  // MARCAS
  async listMarcas(idSuc: number, options?: { soloActivas?: boolean }): Promise<MarcaEntity[]> {
    let items = await queryAllDynamo<MarcaEntity>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      expressionAttributeValues: {
        ':pk': `SUC#${idSuc}`,
        ':skPrefix': 'MARCA#',
      },
      consistentRead: true,
    });
    if (options?.soloActivas) {
      items = items.filter((m) => m.activa !== false);
    }
    return items.sort((a, b) => a.idMarca - b.idMarca);
  }

  async getMarcaById(idMarca: number, idSuc: number): Promise<MarcaEntity | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: Keys.marca(idSuc, idMarca),
        ConsistentRead: true,
      }),
    );
    return (res.Item as MarcaEntity) || null;
  }

  async createMarca(data: { nombreMarca: string; descripMarca?: string }, idSuc: number): Promise<MarcaEntity> {
    const idMarca = await getNextSequence('marca', 6);
    const item: MarcaEntity = {
      idMarca,
      idSuc,
      nombreMarca: data.nombreMarca,
      descripMarca: data.descripMarca || null,
    };
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          ...Keys.marca(idSuc, idMarca),
          GSI1PK: 'MARCAS',
          GSI1SK: item.nombreMarca,
          ...item,
        },
      }),
    );
    return item;
  }

  async updateMarca(
    idMarca: number,
    data: { nombreMarca?: string; descripMarca?: string },
    idSuc: number,
  ): Promise<MarcaEntity | null> {
    const existing = await this.getMarcaById(idMarca, idSuc);
    if (!existing) return null;
    const updated: MarcaEntity = {
      ...existing,
      nombreMarca: data.nombreMarca ?? existing.nombreMarca,
      descripMarca: data.descripMarca ?? existing.descripMarca,
    };
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          ...sinAtributosTecnicos(updated),
          ...Keys.marca(idSuc, idMarca),
          GSI1PK: 'MARCAS',
          GSI1SK: updated.nombreMarca,
        },
      }),
    );
    return updated;
  }

  async deleteMarca(idMarca: number, idSuc: number): Promise<boolean> {
    // ON DELETE RESTRICT: Verificar si existen productos con esta marca
    const checkProds = await queryPageDynamo<MarcaEntity>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      filterExpression: 'idMarca = :idMarca',
      expressionAttributeValues: {
        ':pk': `SUC#${idSuc}`,
        ':skPrefix': 'PROD#',
        ':idMarca': idMarca,
      },
      consistentRead: true,
      limit: 1,
    });
    if (checkProds.items.length > 0) {
      // Borrado lógico: Si contiene productos asociados, desactivar/ocultar para mantener integridad referencial
      await docClient.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: Keys.marca(idSuc, idMarca),
          UpdateExpression: 'SET activa = :inactiva',
          ExpressionAttributeValues: {
            ':inactiva': false,
          },
        }),
      );
      return true;
    }

    await docClient.send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: Keys.marca(idSuc, idMarca),
      }),
    );
    return true;
  }

  // CARGOS
  async listCargos(idSuc: number): Promise<CargoEntity[]> {
    return queryAllDynamo<CargoEntity>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      expressionAttributeValues: {
        ':pk': `SUC#${idSuc}`,
        ':skPrefix': 'CARGO#',
      },
      consistentRead: true,
    });
  }
}

export const catalogoRepository = new CatalogoRepository();
