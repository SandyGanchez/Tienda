import type { Page, Route } from '@playwright/test';

export interface MockRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string>;
}

export interface MockReply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export type MockHandler = (req: MockRequest) => MockReply | undefined | Promise<MockReply | undefined>;

export class ApiMock {
  readonly requests: MockRequest[] = [];
  private handler: MockHandler | null = null;

  on(handler: MockHandler): void {
    this.handler = handler;
  }

  async install(page: Page): Promise<void> {
    await page.route('**/api/**', async (route) => {
      await this.handle(route);
    });
  }

  private async handle(route: Route): Promise<void> {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '') || '/';
    const query = Object.fromEntries(url.searchParams.entries());
    const method = req.method().toUpperCase();
    const rawBody = req.postData();
    let body: unknown = null;
    if (rawBody) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    const mockReq: MockRequest = { method, path, query, body, headers: req.headers() };
    this.requests.push(mockReq);
    const reply = this.handler ? await this.handler(mockReq) : undefined;
    if (reply) {
      await route.fulfill({
        status: reply.status ?? 200,
        contentType: 'application/json',
        headers: reply.headers,
        body: JSON.stringify(reply.body ?? {}),
      });
      return;
    }
    if (method === 'GET' && path === '/public/tienda') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            idSuc: 1,
            nombreSuc: 'Sucursal Centro',
            descripcionSuc: 'Productos para tu día a día',
            logoSuc: null,
          },
        ]),
      });
      return;
    }
    if (method === 'GET' && path === '/public/productos') {
      const body = mockReq.query.limit ? { items: [], nextCursor: null, hasMore: false, categorias: [] } : [];
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ message: `Mock sin handler para ${method} ${path}` }),
    });
  }
}
