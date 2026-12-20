import { GetCommand, PutCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import { errorFuncional } from '../../utils/formatters';
import { queryPageDynamo, type ItemTransaccion } from '../base.repository';

export interface EmpleadoEntity {
  idEmp: number;
  idSuc: number;
  idCargo: number;
  nombreEmp: string;
  apellidoPatEmp: string;
  apellidoMatEmp?: string | null;
  correoEmp: string;
  contrasenaHash: string;
  estadoEmp: boolean;
  telefono?: string | null;
  cargoNombre?: string;
  cargo?: string | null;
  googleSub?: string | null;
  fotoPerfil?: string | null;
  nombreSuc?: string;
  fechaIngreso?: string | null;
}

export interface ClienteEntity {
  idCliente: number;
  nombreCliente: string;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
  correoCliente: string;
  googleSub?: string | null;
  fotoPerfil?: string | null;
  estadoCliente: boolean;
  telefono?: string | null;
  fechaRegistro?: string | null;
  ultimoAcceso?: string | null;
}

export interface IAuthRepository {
  findEmpleadoByEmail(correo: string): Promise<EmpleadoEntity | null>;
  findEmpleadoById(idEmp: number): Promise<EmpleadoEntity | null>;
  findClienteByGoogleSub(googleSub: string): Promise<ClienteEntity | null>;
  findClienteByEmail(correo: string): Promise<ClienteEntity | null>;
  findClienteById(idCliente: number): Promise<ClienteEntity | null>;
  createCliente(data: {
    nombreCliente: string;
    apellidoPatCliente?: string;
    correoCliente: string;
    googleSub?: string;
    fotoPerfil?: string;
    telefono?: string;
  }): Promise<ClienteEntity>;
  updateEmpleadoGoogleSub(idEmp: number, googleSub: string): Promise<EmpleadoEntity | null>;
  updateClienteUltimoAcceso(idCliente: number, fotoPerfil?: string | null): Promise<ClienteEntity | null>;
}

export class AuthRepository implements IAuthRepository {
  // EMPLEADO
  async findEmpleadoByEmail(correo: string): Promise<EmpleadoEntity | null> {
    const pagina = await queryPageDynamo<EmpleadoEntity>({
      tableName: TABLE_NAME,
      indexName: 'GSI2',
      keyConditionExpression: 'GSI2PK = :emailKey',
      expressionAttributeValues: {
        ':emailKey': `EMAIL#${correo.toLowerCase().trim()}`,
      },
      limit: 1,
    });
    return pagina.items[0] || null;
  }

  async findEmpleadoById(idEmp: number): Promise<EmpleadoEntity | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: Keys.empleado(idEmp),
        ConsistentRead: true,
      }),
    );
    return (res.Item as EmpleadoEntity) || null;
  }

  // CLIENTE
  async findClienteByGoogleSub(googleSub: string): Promise<ClienteEntity | null> {
    const pagina = await queryPageDynamo<ClienteEntity>({
      tableName: TABLE_NAME,
      indexName: 'GSI2',
      keyConditionExpression: 'GSI2PK = :subKey',
      expressionAttributeValues: {
        ':subKey': `GOOGLE#${googleSub}`,
      },
      limit: 1,
    });
    return pagina.items[0] || null;
  }

  async findClienteByEmail(correo: string): Promise<ClienteEntity | null> {
    const pagina = await queryPageDynamo<ClienteEntity>({
      tableName: TABLE_NAME,
      indexName: 'GSI2',
      keyConditionExpression: 'GSI2PK = :emailKey',
      expressionAttributeValues: {
        ':emailKey': `EMAIL#${correo.toLowerCase().trim()}`,
      },
      limit: 1,
    });
    return pagina.items[0] || null;
  }

  async findClienteById(idCliente: number): Promise<ClienteEntity | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: Keys.cliente(idCliente),
        ConsistentRead: true,
      }),
    );
    return (res.Item as ClienteEntity) || null;
  }

  async createCliente(data: {
    nombreCliente: string;
    apellidoPatCliente?: string;
    correoCliente: string;
    googleSub?: string;
    fotoPerfil?: string;
    telefono?: string;
  }): Promise<ClienteEntity> {
    const idCliente = await getNextSequence('cliente', 4);
    const now = new Date().toISOString();
    const item: ClienteEntity = {
      idCliente,
      nombreCliente: data.nombreCliente,
      apellidoPatCliente: data.apellidoPatCliente || '',
      correoCliente: data.correoCliente,
      googleSub: data.googleSub || null,
      fotoPerfil: data.fotoPerfil || null,
      telefono: data.telefono || null,
      estadoCliente: true,
      fechaRegistro: now,
      ultimoAcceso: null,
    };

    const gsi2pk = item.googleSub ? `GOOGLE#${item.googleSub}` : `EMAIL#${item.correoCliente.toLowerCase()}`;

    const emailNorm = item.correoCliente.toLowerCase().trim();
    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.cliente(idCliente),
            GSI1PK: 'CLIENTES',
            GSI1SK: `${item.nombreCliente} ${item.apellidoPatCliente || ''}`.trim(),
            GSI2PK: gsi2pk,
            GSI2SK: `CLI#${idCliente}`,
            ...item,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            PK: `UNIQUE_EMAIL#${emailNorm}`,
            SK: 'EMAIL',
            tipo: 'CLIENTE',
            idCliente,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    if (item.googleSub) {
      transactItems.push({
        Put: {
          TableName: TABLE_NAME,
          Item: {
            PK: `UNIQUE_GOOGLE#${item.googleSub}`,
            SK: 'GOOGLE',
            idCliente,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });
    }

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
      return item;
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'TransactionCanceledException') {
        throw errorFuncional('El correo electrónico o cuenta de Google ya está registrado', 409);
      }
      throw error;
    }
  }

  async updateEmpleadoGoogleSub(idEmp: number, googleSub: string): Promise<EmpleadoEntity | null> {
    const res = await docClient.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: Keys.empleado(idEmp),
        UpdateExpression: 'SET googleSub = :sub',
        ExpressionAttributeValues: {
          ':sub': googleSub,
        },
        ReturnValues: 'ALL_NEW',
      }),
    );
    return (res.Attributes as EmpleadoEntity) || null;
  }

  async updateClienteUltimoAcceso(idCliente: number, fotoPerfil?: string | null): Promise<ClienteEntity | null> {
    const updateExpr = fotoPerfil ? 'SET ultimoAcceso = :now, fotoPerfil = :foto' : 'SET ultimoAcceso = :now';
    const exprAttrValues: Record<string, string> = { ':now': new Date().toISOString() };
    if (fotoPerfil) {
      exprAttrValues[':foto'] = fotoPerfil;
    }
    const res = await docClient.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: Keys.cliente(idCliente),
        UpdateExpression: updateExpr,
        ExpressionAttributeValues: exprAttrValues,
        ReturnValues: 'ALL_NEW',
      }),
    );
    return (res.Attributes as ClienteEntity) || null;
  }
}

export const authRepository = new AuthRepository();
