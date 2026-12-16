import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { fromIni } from '@aws-sdk/credential-provider-ini';
import { env } from '../config/env';

export const TABLE_NAME = env.DYNAMODB_TABLE;

const getCredentials = () => {
  if (env.DYNAMODB_ACCESS_KEY_ID && env.DYNAMODB_SECRET_ACCESS_KEY) {
    return {
      accessKeyId: env.DYNAMODB_ACCESS_KEY_ID,
      secretAccessKey: env.DYNAMODB_SECRET_ACCESS_KEY,
    };
  }
  if (!process.env.AWS_LAMBDA_FUNCTION_NAME && env.NODE_ENV !== 'production') {
    try {
      return fromIni({ profile: env.AWS_PROFILE || 'terra-profile' });
    } catch {
      return undefined;
    }
  }
  return undefined;
};

const credentials = getCredentials();

const client = new DynamoDBClient({
  region: env.AWS_REGION,
  ...(env.DYNAMODB_ENDPOINT && { endpoint: env.DYNAMODB_ENDPOINT }),
  ...(credentials && { credentials }),
});

export const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: {
    removeUndefinedValues: true,
    convertClassInstanceToMap: true,
  },
  unmarshallOptions: {
    wrapNumbers: false,
  },
});
