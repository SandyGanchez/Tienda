import { DeleteCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../dynamo.client';
import { Keys } from '../dynamo.keys';
import { queryAllDynamo } from '../base.repository';
import { logWarn } from '../../utils/logger';

export interface FcmTokenEntity {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  token: string;
  usuarioId: number;
  tipoUsuario: 'CLIENTE' | 'EMPLEADO';
  plataforma: 'ANDROID' | 'WEB';
  dispositivo?: string;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IFcmRepository {
  guardarToken(data: {
    usuarioId: number;
    tipoUsuario: 'CLIENTE' | 'EMPLEADO';
    token: string;
    plataforma: 'ANDROID' | 'WEB';
    dispositivo?: string;
  }): Promise<void>;
  eliminarToken(usuarioId: number, tipoUsuario: 'CLIENTE' | 'EMPLEADO', token: string): Promise<void>;
  eliminarTokenInvalido(token: string): Promise<void>;
  obtenerTokensUsuario(usuarioId: number, tipoUsuario: 'CLIENTE' | 'EMPLEADO'): Promise<FcmTokenEntity[]>;
  obtenerTokensEmpleados(): Promise<FcmTokenEntity[]>;
}

export class FcmRepository implements IFcmRepository {
  async guardarToken(data: {
    usuarioId: number;
    tipoUsuario: 'CLIENTE' | 'EMPLEADO';
    token: string;
    plataforma: 'ANDROID' | 'WEB';
    dispositivo?: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    const key =
      data.tipoUsuario === 'CLIENTE'
        ? Keys.fcmTokenCliente(data.usuarioId, data.token)
        : Keys.fcmTokenEmpleado(data.usuarioId, data.token);

    const item: FcmTokenEntity = {
      ...key,
      GSI1PK: 'FCM#DEVICE',
      GSI1SK: data.token,
      token: data.token,
      usuarioId: data.usuarioId,
      tipoUsuario: data.tipoUsuario,
      plataforma: data.plataforma,
      dispositivo: data.dispositivo || 'Unknown',
      activo: true,
      createdAt: now,
      updatedAt: now,
    };

    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: item,
      }),
    );
  }

  async eliminarToken(usuarioId: number, tipoUsuario: 'CLIENTE' | 'EMPLEADO', token: string): Promise<void> {
    const key =
      tipoUsuario === 'CLIENTE' ? Keys.fcmTokenCliente(usuarioId, token) : Keys.fcmTokenEmpleado(usuarioId, token);

    await docClient.send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: key,
      }),
    );
  }

  async eliminarTokenInvalido(token: string): Promise<void> {
    try {
      const items = await queryAllDynamo<FcmTokenEntity>({
        tableName: TABLE_NAME,
        indexName: 'GSI1',
        keyConditionExpression: 'GSI1PK = :gsi1pk AND GSI1SK = :token',
        expressionAttributeValues: {
          ':gsi1pk': 'FCM#DEVICE',
          ':token': token,
        },
      });

      for (const item of items) {
        await docClient.send(
          new DeleteCommand({
            TableName: TABLE_NAME,
            Key: { PK: item.PK, SK: item.SK },
          }),
        );
      }
    } catch (e: unknown) {
      logWarn('fcm_eliminar_token_invalido_error', { error: e });
    }
  }

  async obtenerTokensUsuario(usuarioId: number, tipoUsuario: 'CLIENTE' | 'EMPLEADO'): Promise<FcmTokenEntity[]> {
    const pk = tipoUsuario === 'CLIENTE' ? `CLI#${usuarioId}` : `EMP#${usuarioId}`;
    return queryAllDynamo<FcmTokenEntity>({
      tableName: TABLE_NAME,
      keyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      expressionAttributeValues: {
        ':pk': pk,
        ':skPrefix': 'FCM#',
      },
    });
  }

  async obtenerTokensEmpleados(): Promise<FcmTokenEntity[]> {
    return queryAllDynamo<FcmTokenEntity>({
      tableName: TABLE_NAME,
      indexName: 'GSI1',
      keyConditionExpression: 'GSI1PK = :gsi1pk',
      filterExpression: 'tipoUsuario = :tipo AND activo = :activo',
      expressionAttributeValues: {
        ':gsi1pk': 'FCM#DEVICE',
        ':tipo': 'EMPLEADO',
        ':activo': true,
      },
    });
  }
}

export const fcmRepository = new FcmRepository();
