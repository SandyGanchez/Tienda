import { GetCommand, QueryCommand, PutCommand, DeleteCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from './dynamo.client';
import { errorFuncional, esErrorAplicacion } from '../errors/app-error';

export type ClaveDynamo = Record<string, unknown>;
export type ValoresExpresion = Record<string, unknown>;
export type ItemTransaccion = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export const MAX_PAGINA_DYNAMODB = 100;
export const PAGINA_POR_DEFECTO = 50;
export const MAX_PAGINAS_DEFENSIVO = 100;
export const MAX_ELEMENTOS_DEFENSIVO = 10000;
export const MAX_ITEMS_TRANSACCION = 100;

export const MAX_URL_CURSOR = 4096;

const ATRIBUTOS_TECNICOS = ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK'] as const;

/**
 * Devuelve una copia sin claves técnicas/GSI para evitar que un Put de
 * actualización herede índices obsoletos desde la entidad leída.
 */
export function sinAtributosTecnicos<T extends object>(entidad: T): T {
  const copia: Record<string, unknown> = { ...(entidad as unknown as Record<string, unknown>) };
  for (const atributo of ATRIBUTOS_TECNICOS) delete copia[atributo];
  return copia as T;
}

export function validarLimiteTransaccion(items: ReadonlyArray<unknown>): void {
  if (items.length > MAX_ITEMS_TRANSACCION) {
    throw errorFuncional(`La transacción excede el límite de ${MAX_ITEMS_TRANSACCION} ítems de DynamoDB`, 400);
  }
}

export interface QueryPageOptions {
  indexName?: string;
  scanIndexForward?: boolean;
  consistentRead?: boolean;
  limit?: number;
  cursor?: string | null;
  filterExpression?: string;
  expressionAttributeNames?: Record<string, string>;
}

export interface QueryAllOptions {
  indexName?: string;
  scanIndexForward?: boolean;
  consistentRead?: boolean;
  filterExpression?: string;
  expressionAttributeNames?: Record<string, string>;
  pageSize?: number;
  maxItems?: number;
  maxPages?: number;
}

export interface PaginaResultado<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface QueryDynamoParams {
  tableName?: string;
  keyConditionExpression: string;
  expressionAttributeValues: ValoresExpresion;
  indexName?: string;
  scanIndexForward?: boolean;
  consistentRead?: boolean;
  filterExpression?: string;
  expressionAttributeNames?: Record<string, string>;
}

export interface QueryPageDynamoParams extends QueryDynamoParams {
  limit?: number;
  cursor?: string | null;
}

export interface QueryAllDynamoParams extends QueryDynamoParams {
  pageSize?: number;
  maxItems?: number;
  maxPages?: number;
}

function normalizarLimite(limit: number | undefined): number {
  if (limit === undefined) return PAGINA_POR_DEFECTO;
  if (!Number.isInteger(limit) || limit < 1) {
    throw errorFuncional('El límite de paginación debe ser un entero mayor que cero', 400);
  }
  return Math.min(limit, MAX_PAGINA_DYNAMODB);
}

export function codificarCursor(lastEvaluatedKey: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(lastEvaluatedKey), 'utf8').toString('base64url');
}

export function decodificarCursor(cursor: string): Record<string, unknown> {
  if (typeof cursor !== 'string' || !cursor.trim() || cursor.length > 4096) {
    throw errorFuncional('Cursor de paginación no válido', 400);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length === 0) {
      throw new Error('cursor vacío');
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (esErrorAplicacion(error)) throw error;
    throw errorFuncional('Cursor de paginación no válido', 400);
  }
}

/**
 * Contrato claro de paginación: devuelve una página acotada y un cursor opaco
 * para solicitar la siguiente. El cliente no necesita conocer LastEvaluatedKey.
 */
export async function queryPageDynamo<T>(params: QueryPageDynamoParams): Promise<PaginaResultado<T>> {
  const limit = normalizarLimite(params.limit);
  const exclusiveStartKey = params.cursor ? decodificarCursor(params.cursor) : undefined;

  const res = await docClient.send(
    new QueryCommand({
      TableName: params.tableName || TABLE_NAME,
      IndexName: params.indexName,
      KeyConditionExpression: params.keyConditionExpression,
      FilterExpression: params.filterExpression,
      ExpressionAttributeNames: params.expressionAttributeNames,
      ExpressionAttributeValues: params.expressionAttributeValues,
      ScanIndexForward: params.scanIndexForward ?? true,
      ConsistentRead: params.indexName ? false : (params.consistentRead ?? true),
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );

  const lastEvaluatedKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  const nextCursor = lastEvaluatedKey ? codificarCursor(lastEvaluatedKey) : null;
  return {
    items: (res.Items || []) as T[],
    nextCursor,
    hasMore: nextCursor !== null,
  };
}

/**
 * Recorre todas las páginas con ExclusiveStartKey. Si supera el tope defensivo
 * lanza un error explícito en lugar de devolver una lista truncada en silencio.
 */
export async function queryAllDynamo<T>(params: QueryAllDynamoParams): Promise<T[]> {
  const maxItems = params.maxItems ?? MAX_ELEMENTOS_DEFENSIVO;
  const maxPages = params.maxPages ?? MAX_PAGINAS_DEFENSIVO;
  const pageSize = params.pageSize ?? MAX_PAGINA_DYNAMODB;

  const items: T[] = [];
  let cursor: string | null | undefined;
  let paginas = 0;
  let cursorAnterior: string | null | undefined;

  do {
    paginas += 1;
    if (paginas > maxPages) {
      throw errorFuncional(`La consulta excede el límite defensivo de ${maxPages} páginas`, 500);
    }

    const pagina: PaginaResultado<T> = await queryPageDynamo<T>({
      ...params,
      limit: pageSize,
      cursor,
    });

    items.push(...pagina.items);
    if (items.length > maxItems) {
      throw errorFuncional(`La consulta excede el límite defensivo de ${maxItems} elementos`, 500);
    }

    cursorAnterior = cursor;
    cursor = pagina.nextCursor;
    if (cursor && cursor === cursorAnterior) {
      throw errorFuncional('La paginación de DynamoDB devolvió un cursor repetido', 500);
    }
  } while (cursor);

  return items;
}

/**
 * =========================================================================
 * Interface Segregation Principle (ISP) - Repositorios
 * =========================================================================
 * Clientes de sólo lectura (como catálogos públicos o validadores de stock)
 * no deben depender de métodos destructivos (deleteByKey) ni de transacciones.
 */
export interface IReadOnlyRepository<T> {
  readonly tableName: string;
  getByKey(key: ClaveDynamo, consistentRead?: boolean): Promise<T | null>;
  queryItems(keyCondition: string, values: ValoresExpresion, options?: QueryAllOptions): Promise<T[]>;
  queryPage(keyCondition: string, values: ValoresExpresion, options?: QueryPageOptions): Promise<PaginaResultado<T>>;
}

export interface IWriteOnlyRepository<T> {
  putItem(item: T | object, conditionExpression?: string): Promise<void>;
  deleteByKey(key: ClaveDynamo): Promise<void>;
}

export interface ITransactionalRepository {
  executeTransaction(transactItems: ReadonlyArray<ItemTransaccion>, conflictErrorMessage?: string): Promise<void>;
}

/**
 * Contrato completo compuesto para repositorios que requieren lectura, escritura y transacciones.
 */
export interface IRepository<T> extends IReadOnlyRepository<T>, IWriteOnlyRepository<T>, ITransactionalRepository {}

/**
 * BaseDynamoRepository: Supertipo abstracto para repositorios en AWS DynamoDB Single-Table.
 * Cumple LSP e ISP:
 * - Implementa interfaces segregadas permitiendo que los consumidores utilicen sólo la interfaz requerida.
 * - Garantiza un contrato consistente para todas las operaciones de persistencia.
 */
export abstract class BaseDynamoRepository<T> implements IRepository<T> {
  readonly tableName: string;

  constructor(tableName: string = TABLE_NAME) {
    this.tableName = tableName;
  }

  /**
   * Obtiene un registro por su clave primaria (PK y opcional SK).
   */
  async getByKey(key: ClaveDynamo, consistentRead = true): Promise<T | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: key,
        ConsistentRead: consistentRead,
      }),
    );
    return (res.Item as T) || null;
  }

  /**
   * Consulta una página acotada con cursor opaco.
   */
  async queryPage(
    keyCondition: string,
    values: ValoresExpresion,
    options?: QueryPageOptions,
  ): Promise<PaginaResultado<T>> {
    return queryPageDynamo<T>({
      tableName: this.tableName,
      keyConditionExpression: keyCondition,
      expressionAttributeValues: values,
      indexName: options?.indexName,
      scanIndexForward: options?.scanIndexForward,
      consistentRead: options?.consistentRead,
      limit: options?.limit,
      cursor: options?.cursor,
      filterExpression: options?.filterExpression,
      expressionAttributeNames: options?.expressionAttributeNames,
    });
  }

  /**
   * Recorre todas las páginas de una consulta (sin truncar listados).
   */
  async queryAll(keyCondition: string, values: ValoresExpresion, options?: QueryAllOptions): Promise<T[]> {
    return queryAllDynamo<T>({
      tableName: this.tableName,
      keyConditionExpression: keyCondition,
      expressionAttributeValues: values,
      indexName: options?.indexName,
      scanIndexForward: options?.scanIndexForward,
      consistentRead: options?.consistentRead,
      filterExpression: options?.filterExpression,
      expressionAttributeNames: options?.expressionAttributeNames,
      pageSize: options?.pageSize,
      maxItems: options?.maxItems,
      maxPages: options?.maxPages,
    });
  }

  /**
   * Alias compatible: toda consulta de listado pagina hasta agotar resultados.
   */
  async queryItems(keyCondition: string, values: ValoresExpresion, options?: QueryAllOptions): Promise<T[]> {
    return this.queryAll(keyCondition, values, options);
  }

  /**
   * Guarda o reemplaza un ítem completo en DynamoDB.
   */
  async putItem(item: T | object, conditionExpression?: string): Promise<void> {
    await docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: { ...item },
        ConditionExpression: conditionExpression,
      }),
    );
  }

  /**
   * Elimina un ítem por su clave primaria.
   */
  async deleteByKey(key: ClaveDynamo): Promise<void> {
    await docClient.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: key,
      }),
    );
  }

  /**
   * Ejecuta transacciones atómicas de escritura en DynamoDB con manejo consistente
   * de excepciones.
   */
  async executeTransaction(
    transactItems: ReadonlyArray<ItemTransaccion>,
    conflictErrorMessage = 'Conflicto de concurrencia o integridad referencial en DynamoDB',
  ): Promise<void> {
    try {
      await docClient.send(
        new TransactWriteCommand({
          TransactItems: [...transactItems],
        }),
      );
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'TransactionCanceledException') {
        throw errorFuncional(conflictErrorMessage, 409);
      }
      throw error;
    }
  }
}
