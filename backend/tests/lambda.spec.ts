import { handler } from '../src/lambda';

describe('Lambda handler compatible con Node.js 24', () => {
  it('expone una firma async de dos argumentos sin callback', () => {
    expect(handler.length).toBeLessThanOrEqual(2);
  });

  it('responde /api/health ante un evento de API Gateway HTTP API v2', async () => {
    const event = {
      version: '2.0',
      routeKey: '$default',
      rawPath: '/api/health',
      rawQueryString: '',
      headers: {},
      requestContext: {
        http: {
          method: 'GET',
          sourceIp: '127.0.0.1',
          path: '/api/health',
        },
      },
      isBase64Encoded: false,
    };

    const result = (await handler(event, {} as never)) as {
      statusCode: number;
      body: string;
    };

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body) as { status: string; version: string };
    expect(body.status).toBe('ok');
    expect(typeof body.version).toBe('string');
    expect(body.version.length).toBeGreaterThan(0);
  });
});
