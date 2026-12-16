import { GetCommand, PutCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../dynamo.client';
import { getNextSequence, Keys } from '../dynamo.keys';
import { type EmpleadoEntity } from './auth.repository';
import { errorFuncional } from '../../utils/formatters';
import { queryAllDynamo, sinAtributosTecnicos, type ItemTransaccion } from '../base.repository';

export interface IEmpleadoRepository {
  listEmpleados(idSuc: number): Promise<EmpleadoEntity[]>;
  getEmpleadoById(idEmp: number): Promise<EmpleadoEntity | null>;
  createEmpleado(data: Omit<EmpleadoEntity, 'idEmp'>): Promise<EmpleadoEntity>;
  updateEmpleado(idEmp: number, data: Partial<EmpleadoEntity>): Promise<EmpleadoEntity | null>;
  deleteEmpleado(idEmp: number): Promise<boolean>;
}

export class EmpleadoRepository implements IEmpleadoRepository {
  async listEmpleados(idSuc: number): Promise<EmpleadoEntity[]> {
    const items = await queryAllDynamo<EmpleadoEntity>({
      tableName: TABLE_NAME,
      indexName: 'GSI1',
      keyConditionExpression: 'GSI1PK = :sucKey',
      expressionAttributeValues: {
        ':sucKey': `SUC#${idSuc}#EMPLEADOS`,
      },
    });
    return items.sort((a, b) => a.idEmp - b.idEmp);
  }

  async getEmpleadoById(idEmp: number): Promise<EmpleadoEntity | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: Keys.empleado(idEmp),
        ConsistentRead: true,
      }),
    );
    return (res.Item as EmpleadoEntity) || null;
  }

  async createEmpleado(data: Omit<EmpleadoEntity, 'idEmp'>): Promise<EmpleadoEntity> {
    const idEmp = await getNextSequence('empleado', 4);
    const item: EmpleadoEntity = {
      ...data,
      idEmp,
      estadoEmp: data.estadoEmp !== false,
    };

    const emailNorm = item.correoEmp.toLowerCase().trim();

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...Keys.empleado(idEmp),
            GSI1PK: `SUC#${item.idSuc}#EMPLEADOS`,
            GSI1SK: `${item.apellidoPatEmp}#${item.nombreEmp}`,
            GSI2PK: `EMAIL#${emailNorm}`,
            GSI2SK: `EMP#${idEmp}`,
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
            tipo: 'EMPLEADO',
            idEmp,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
      return item;
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'TransactionCanceledException') {
        throw errorFuncional('El correo electrónico ya está registrado por otro empleado', 409);
      }
      throw error;
    }
  }

  async updateEmpleado(idEmp: number, data: Partial<EmpleadoEntity>): Promise<EmpleadoEntity | null> {
    const existing = await this.getEmpleadoById(idEmp);
    if (!existing) return null;

    const updated: EmpleadoEntity = {
      ...existing,
      ...data,
      idEmp,
    };

    const oldEmailNorm = existing.correoEmp.toLowerCase().trim();
    const newEmailNorm = updated.correoEmp.toLowerCase().trim();

    const transactItems: ItemTransaccion[] = [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: {
            ...sinAtributosTecnicos(updated),
            ...Keys.empleado(idEmp),
            GSI1PK: `SUC#${updated.idSuc}#EMPLEADOS`,
            GSI1SK: `${updated.apellidoPatEmp}#${updated.nombreEmp}`,
            GSI2PK: `EMAIL#${newEmailNorm}`,
            GSI2SK: `EMP#${idEmp}`,
          },
        },
      },
    ];

    if (oldEmailNorm !== newEmailNorm) {
      transactItems.push(
        {
          Delete: {
            TableName: TABLE_NAME,
            Key: { PK: `UNIQUE_EMAIL#${oldEmailNorm}`, SK: 'EMAIL' },
          },
        },
        {
          Put: {
            TableName: TABLE_NAME,
            Item: {
              PK: `UNIQUE_EMAIL#${newEmailNorm}`,
              SK: 'EMAIL',
              tipo: 'EMPLEADO',
              idEmp,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      );
    }

    try {
      await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
      return updated;
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'TransactionCanceledException') {
        throw errorFuncional('El nuevo correo electrónico ya está en uso', 409);
      }
      throw error;
    }
  }

  async deleteEmpleado(idEmp: number): Promise<boolean> {
    const existing = await this.getEmpleadoById(idEmp);
    if (!existing) return true;

    const emailNorm = existing.correoEmp.toLowerCase().trim();

    const transactItems: ItemTransaccion[] = [
      {
        Delete: {
          TableName: TABLE_NAME,
          Key: Keys.empleado(idEmp),
        },
      },
      {
        Delete: {
          TableName: TABLE_NAME,
          Key: { PK: `UNIQUE_EMAIL#${emailNorm}`, SK: 'EMAIL' },
        },
      },
    ];
    await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    return true;
  }
}

export const empleadoRepository = new EmpleadoRepository();
