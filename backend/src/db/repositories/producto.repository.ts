import { BatchGetCommand } from '@aws-sdk/lib-dynamodb';
import { docClient } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import {
  BaseDynamoRepository,
  sinAtributosTecnicos,
  type ItemTransaccion,
  type PaginaResultado,
  type ValoresExpresion,
} from '../base.repository';
import { errorFuncional } from '../../errors/app-error';

export interface ProductoEntity {
  idPro: number;
  idSuc: number;
  nombrePro: string;
  precioVentaPro: number;
  costoPro: number;
  existenciaPro: number;
  stockMinimoPro: number;
  tamanoPro?: string | null;
  presentacionPro?: string | null;
  tipoPro?: string | null;
  codigoQR?: string | null;
  skuPro?: string | null;
  imagenPro?: string | null;
  activoPro: boolean;
  idMarca?: number | null;
  marcaNombre?: string | null;
  idCat?: number | null;
  categoriaNombre?: string | null;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
}

const MAX_CLAVES_BATCH_GET = 100;
const MAX_REINTENTOS_BATCH_GET = 3;

/**
 * =========================================================================
 * Interface Segregation Principle (ISP) - Repositorio de Productos
 * =========================================================================
 * - IProductoCatalogReader: Clientes que solo necesitan consultar el catálogo
 * - IProductoCatalogWriter: Módulos administrativos encargados de mutaciones
 */
export interface ProductoPageOptions {
  limit?: number;
  cursor?: string | null;
  soloActivos?: boolean;
  idCat?: number;
  idMarca?: number;
}

export interface IProductoCatalogReader {
  listProductos(idSuc: number, options?: { idCat?: number; soloActivos?: boolean }): Promise<ProductoEntity[]>;
  listProductosPage(idSuc: number, options?: ProductoPageOptions): Promise<PaginaResultado<ProductoEntity>>;
  getProductoById(idPro: number, idSuc: number): Promise<ProductoEntity | null>;
  getProductosByIds(ids: readonly number[], idSuc: number): Promise<ProductoEntity[]>;
  findByCodigoQR(codigoQR: string): Promise<ProductoEntity | null>;
}

export interface IProductoCatalogWriter {
  createProducto(data: Omit<ProductoEntity, 'idPro'>): Promise<ProductoEntity>;
  updateProducto(idPro: number, data: Partial<ProductoEntity>, idSuc: number): Promise<ProductoEntity | null>;
  deleteProducto(idPro: number, idSuc: number): Promise<boolean>;
}

export interface IProductoRepository extends IProductoCatalogReader, IProductoCatalogWriter {}

/**
 * ProductoRepository: Repositorio para la gestión de productos en DynamoDB Single-Table.
 * Hereda de BaseDynamoRepository e implementa IProductoRepository cumpliendo LSP e ISP.
 */
export class ProductoRepository extends BaseDynamoRepository<ProductoEntity> implements IProductoRepository {
  async listProductos(idSuc: number, options?: { idCat?: number; soloActivos?: boolean }): Promise<ProductoEntity[]> {
    let items: ProductoEntity[];

    if (options?.idCat) {
      items = await this.queryAll(
        'GSI1PK = :catKey',
        { ':catKey': `CAT#${options.idCat}#PRODS` },
        { indexName: 'GSI1' },
      );
    } else {
      items = await this.queryAll(
        'PK = :pk AND begins_with(SK, :skPrefix)',
        {
          ':pk': `SUC#${idSuc}`,
          ':skPrefix': 'PROD#',
        },
        { consistentRead: true },
      );
    }

    if (options?.soloActivos) {
      items = items.filter((p) => p.activoPro !== false);
    }

    return items.sort((a, b) => (a.nombrePro || '').localeCompare(b.nombrePro || ''));
  }

  async listProductosPage(idSuc: number, options: ProductoPageOptions = {}): Promise<PaginaResultado<ProductoEntity>> {
    const values: ValoresExpresion = {};
    const filtros: string[] = [];
    let keyCondition: string;
    let indexName: string | undefined;

    if (options.idCat) {
      keyCondition = 'GSI1PK = :catKey';
      values[':catKey'] = `CAT#${options.idCat}#PRODS`;
      indexName = 'GSI1';
    } else {
      keyCondition = 'PK = :pk AND begins_with(SK, :skPrefix)';
      values[':pk'] = `SUC#${idSuc}`;
      values[':skPrefix'] = 'PROD#';
    }

    if (options.soloActivos) {
      filtros.push('(attribute_not_exists(activoPro) OR activoPro <> :inactivo)');
      values[':inactivo'] = false;
    }
    if (options.idMarca) {
      filtros.push('idMarca = :idMarca');
      values[':idMarca'] = options.idMarca;
    }

    return this.queryPage(keyCondition, values, {
      indexName,
      consistentRead: !indexName,
      limit: options.limit,
      cursor: options.cursor ?? null,
      filterExpression: filtros.length > 0 ? filtros.join(' AND ') : undefined,
    });
  }

  async getProductoById(idPro: number, idSuc: number): Promise<ProductoEntity | null> {
    return this.getByKey(Keys.producto(idSuc, idPro));
  }

  async getProductosByIds(ids: readonly number[], idSuc: number): Promise<ProductoEntity[]> {
    const unicos = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
    if (unicos.length === 0) return [];
    if (unicos.length > MAX_CLAVES_BATCH_GET) {
      throw errorFuncional(
        `No se pueden consultar más de ${MAX_CLAVES_BATCH_GET} productos en una sola operación`,
        400,
      );
    }

    let pendientes: Array<{ PK: string; SK: string }> = unicos.map((idPro) => Keys.producto(idSuc, idPro));
    const encontrados: ProductoEntity[] = [];

    for (let intento = 0; intento < MAX_REINTENTOS_BATCH_GET && pendientes.length > 0; intento += 1) {
      const res = await docClient.send(
        new BatchGetCommand({
          RequestItems: {
            [this.tableName]: {
              Keys: pendientes,
              ConsistentRead: true,
            },
          },
        }),
      );

      const lote = (res.Responses?.[this.tableName] || []) as ProductoEntity[];
      encontrados.push(...lote);

      const noProcesadas = res.UnprocessedKeys?.[this.tableName]?.Keys;
      pendientes = Array.isArray(noProcesadas) ? (noProcesadas as Array<{ PK: string; SK: string }>) : [];
    }

    if (pendientes.length > 0) {
      throw errorFuncional('No fue posible leer todos los productos solicitados. Intenta nuevamente.', 503);
    }

    return encontrados;
  }

  async findByCodigoQR(codigoQR: string): Promise<ProductoEntity | null> {
    const pagina = await this.queryPage(
      'GSI2PK = :qrKey',
      { ':qrKey': `QR#${codigoQR.trim()}` },
      { indexName: 'GSI2', limit: 1 },
    );
    return pagina.items[0] || null;
  }

  async createProducto(data: Omit<ProductoEntity, 'idPro'>): Promise<ProductoEntity> {
    const idPro = await getNextSequence('producto', 6);
    const now = new Date().toISOString();
    const item: ProductoEntity = {
      ...data,
      idPro,
      activoPro: data.activoPro !== false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.producto(item.idSuc, idPro),
            GSI1PK: `CAT#${item.idCat || 0}#PRODS`,
            GSI1SK: String(item.precioVentaPro).padStart(8, '0'),
            ...(item.codigoQR && { GSI2PK: `QR#${item.codigoQR}`, GSI2SK: `PROD#${idPro}` }),
            ...item,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    // SQL FOREIGN KEY: Validar que la categoría exista
    if (item.idCat) {
      transactItems.push({
        ConditionCheck: {
          TableName: this.tableName,
          Key: Keys.categoria(item.idSuc, item.idCat),
          ConditionExpression: 'attribute_exists(PK)',
        },
      });
    }

    // SQL FOREIGN KEY: Validar que la marca exista
    if (item.idMarca) {
      transactItems.push({
        ConditionCheck: {
          TableName: this.tableName,
          Key: Keys.marca(item.idSuc, item.idMarca),
          ConditionExpression: 'attribute_exists(PK)',
        },
      });
    }

    await this.executeTransaction(
      transactItems,
      'Violación de clave foránea: La categoría o marca seleccionada no existe en la base de datos',
    );
    return item;
  }

  async updateProducto(idPro: number, data: Partial<ProductoEntity>, idSuc: number): Promise<ProductoEntity | null> {
    const existing = await this.getProductoById(idPro, idSuc);
    if (!existing) return null;

    const now = new Date().toISOString();
    const currentVersion = existing.version || 1;
    const updated: ProductoEntity = {
      ...existing,
      ...data,
      idPro,
      idSuc,
      version: currentVersion + 1,
      updatedAt: now,
      createdAt: existing.createdAt || now,
    };

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.producto(idSuc, idPro),
            GSI1PK: `CAT#${updated.idCat || 0}#PRODS`,
            GSI1SK: String(updated.precioVentaPro).padStart(8, '0'),
            ...(updated.codigoQR ? { GSI2PK: `QR#${updated.codigoQR}`, GSI2SK: `PROD#${idPro}` } : {}),
          },
          // SQL Optimistic Locking: Verifica que la versión coincida para evitar Lost Updates
          ConditionExpression: 'attribute_exists(PK) AND (attribute_not_exists(version) OR version = :ver)',
          ExpressionAttributeValues: {
            ':ver': currentVersion,
          },
        },
      },
    ];

    // SQL FOREIGN KEY: Validar categoría si existe
    if (updated.idCat) {
      transactItems.push({
        ConditionCheck: {
          TableName: this.tableName,
          Key: Keys.categoria(idSuc, updated.idCat),
          ConditionExpression: 'attribute_exists(PK)',
        },
      });
    }

    // SQL FOREIGN KEY: Validar marca si existe
    if (updated.idMarca) {
      transactItems.push({
        ConditionCheck: {
          TableName: this.tableName,
          Key: Keys.marca(idSuc, updated.idMarca),
          ConditionExpression: 'attribute_exists(PK)',
        },
      });
    }

    await this.executeTransaction(
      transactItems,
      'Conflicto de concurrencia o integridad referencial: El producto fue modificado por otro usuario o la categoría/marca no existe',
    );
    return updated;
  }

  async deleteProducto(idPro: number, idSuc: number): Promise<boolean> {
    await this.deleteByKey(Keys.producto(idSuc, idPro));
    return true;
  }
}

export const productoRepository = new ProductoRepository();
