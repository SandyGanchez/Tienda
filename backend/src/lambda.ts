import serverlessExpress from '@vendia/serverless-express';
import { app } from './app';

const serverless = serverlessExpress({ app }) as unknown as (event: unknown, context: unknown) => Promise<unknown>;

/**
 * AWS Lambda Node.js 24 eliminó los handlers basados en callback.
 * Exportamos una función de dos argumentos que devuelve la promesa de
 * @vendia/serverless-express para que el runtime la trate como handler async.
 */
export async function handler(event: unknown, context: unknown): Promise<unknown> {
  return serverless(event, context);
}
