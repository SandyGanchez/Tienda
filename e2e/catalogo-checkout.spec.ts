import { test, expect } from '@playwright/test';
import { ApiMock } from './support/mock-api';
import { CLIENTE_SESION, productoPublico, seedCliente } from './support/fixtures';

test.describe('Catálogo cliente → carrito → checkout → pedido', () => {
  let api: ApiMock;

  test.beforeEach(async ({ page }) => {
    api = new ApiMock();
    await api.install(page);
  });

  test('cliente agrega producto, completa checkout y recibe instrucciones bancarias', async ({ page }) => {
    const creado = {
      id: 'ped-1001',
      folio: 'F-1001',
      uuidPedido: '11111111-1111-4111-8111-111111111111',
      fechaPedido: '2026-12-17T10:00:00.000Z',
      fechaLimitePago: '2026-12-17T22:00:00.000Z',
      estado: 'PENDIENTE_PAGO',
      total: 25,
      tieneComprobante: false,
      fechaComprobante: null,
      motivoRechazo: null,
      fechaRevision: null,
      items: [
        {
          id: '1',
          productoId: '1',
          nombre: 'Jugo de Naranja',
          imagen: null,
          presentacion: '500 ml · Botella',
          cantidad: 1,
          precioUnitario: 25,
          subtotal: 25,
        },
      ],
      configuracionTransferencia: {
        banco: 'BBVA',
        titular: 'Tienda Doña Paty',
        clabe: '012180001234567890',
        numeroCuenta: null,
        instrucciones: 'Envía tu comprobante dentro de las próximas 12 horas.',
      },
    };

    const productos = [productoPublico()];
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/public/productos') {
        if (req.query['limit']) {
          return {
            body: {
              items: productos,
              nextCursor: null,
              hasMore: false,
              categorias: [{ id: '1', nombre: 'Bebidas' }],
            },
          };
        }
        return { body: productos };
      }
      if (req.method === 'GET' && req.path === '/cliente/configuracion-transferencia') {
        return { body: { configuracion: creado.configuracionTransferencia } };
      }
      if (req.method === 'POST' && req.path === '/cliente/pedidos') {
        return { status: 201, body: creado };
      }
      return undefined;
    });

    await seedCliente(page);
    await page.goto('/catalogo');

    await expect(page.getByRole('heading', { name: /Jugo de Naranja/ })).toBeVisible();
    const peticionCatalogo = api.requests.find((r) => r.method === 'GET' && r.path === '/public/productos');
    expect(peticionCatalogo?.query).toMatchObject({ limit: '16' });
    await page.getByRole('button', { name: 'Agregar al carrito' }).click();

    await page.locator('a[href="/carrito"]:visible').first().click();
    await page.waitForURL('**/carrito');
    await expect(page.getByRole('heading', { name: 'Mi Carrito' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Jugo de Naranja/ })).toBeVisible();
    await page.getByRole('button', { name: /Continuar compra/i }).click();

    await page.waitForURL('**/checkout');
    await expect(page.getByRole('heading', { name: /Finaliza tu reserva/i })).toBeVisible();
    await page.getByRole('button', { name: 'Generar reserva' }).click();

    await expect(page.getByRole('heading', { name: 'Pedido #F-1001' })).toBeVisible();
    await expect(page.getByText('012180001234567890')).toBeVisible();
    await expect(page.getByText('BBVA')).toBeVisible();

    const pedidoReq = api.requests.find((r) => r.method === 'POST' && r.path === '/cliente/pedidos');
    expect(pedidoReq?.body).toMatchObject({
      items: [{ id: '1', cantidad: 1 }],
    });
    expect((pedidoReq?.body as { uuidPedido?: string }).uuidPedido).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(CLIENTE_SESION.token).toBeTruthy();
  });

  test('catálogo móvil: la barra inferior no tapa la última tarjeta y su botón + responde', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const productos = Array.from({ length: 20 }, (_, indice) =>
      productoPublico({
        id: String(indice + 1),
        uuid: `prod-${indice + 1}`,
        nombre: `Producto ${indice + 1}`,
      }),
    );
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/public/productos') {
        const limit = Number(req.query['limit'] || 16);
        const offset = Number(req.query['cursor'] || 0);
        const items = productos.slice(offset, offset + limit);
        const nextOffset = offset + items.length;
        const hasMore = nextOffset < productos.length;
        return {
          body: {
            items,
            nextCursor: hasMore ? String(nextOffset) : null,
            hasMore,
            categorias: [{ id: '1', nombre: 'Bebidas' }],
          },
        };
      }
      return undefined;
    });

    await seedCliente(page);
    await page.goto('/catalogo');

    await expect(page.getByRole('heading', { name: /^Producto 1\b/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Producto 17\b/ })).toHaveCount(0);

    const scroller = page.locator('app-cliente-shell main');
    await scroller.evaluate((elemento) => {
      elemento.scrollTop = elemento.scrollHeight;
    });

    await expect(page.getByRole('heading', { name: /^Producto 20\b/ })).toBeVisible();
    const segundaPagina = api.requests.find(
      (r) => r.method === 'GET' && r.path === '/public/productos' && r.query['cursor'] === '16',
    );
    expect(segundaPagina?.query).toMatchObject({ limit: '16', cursor: '16' });

    const ultimaTarjeta = page.locator('app-product-card').filter({ hasText: 'Producto 20' });
    const botonAgregar = ultimaTarjeta.getByRole('button', { name: 'Agregar al carrito' });
    await botonAgregar.scrollIntoViewIfNeeded();
    await expect(botonAgregar).toBeVisible();
    await expect(botonAgregar).toBeInViewport();

    const navMovil = page.locator('app-cliente-shell nav').last();
    const [cajaBoton, cajaNav] = await Promise.all([botonAgregar.boundingBox(), navMovil.boundingBox()]);
    expect(cajaBoton).not.toBeNull();
    expect(cajaNav).not.toBeNull();
    expect(cajaBoton!.y + cajaBoton!.height).toBeLessThanOrEqual(cajaNav!.y + 1);

    await botonAgregar.click();
    await expect(page.getByText('Producto 20 se agregó al carrito.')).toBeVisible();
  });

  test('catálogo envía búsqueda y filtro de categoría al backend', async ({ page }) => {
    const jugo = productoPublico({
      id: '1',
      uuid: 'prod-1',
      nombre: 'Jugo de Naranja',
      categoria: { id: 'cat-bebidas', nombre: 'Bebidas' },
    });
    const galletas = productoPublico({
      id: '2',
      uuid: 'prod-2',
      nombre: 'Galletas de Avena',
      categoria: { id: 'cat-botanas', nombre: 'Botanas' },
    });
    const todos = [jugo, galletas];
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/public/productos') {
        const q = (req.query['q'] || '').toLowerCase();
        const idCat = req.query['idCat'] || '';
        const items = todos.filter((producto) => {
          const coincideTexto = !q || String(producto['nombre']).toLowerCase().includes(q);
          const categoria = producto['categoria'] as { id: string };
          return coincideTexto && (!idCat || categoria.id === idCat);
        });
        return {
          body: {
            items,
            nextCursor: null,
            hasMore: false,
            categorias: [
              { id: 'cat-bebidas', nombre: 'Bebidas' },
              { id: 'cat-botanas', nombre: 'Botanas' },
            ],
          },
        };
      }
      return undefined;
    });

    await seedCliente(page);
    await page.goto('/catalogo');

    await expect(page.getByRole('heading', { name: /Jugo de Naranja/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Botanas' })).toBeVisible();

    await page.getByPlaceholder('Buscar por nombre o marca...').fill('galletas');
    await expect
      .poll(() => api.requests.some((r) => r.path === '/public/productos' && r.query['q'] === 'galletas'))
      .toBe(true);
    await expect(page.getByRole('heading', { name: /Galletas de Avena/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Jugo de Naranja/ })).toHaveCount(0);

    await page.getByPlaceholder('Buscar por nombre o marca...').fill('');
    await expect(page.getByRole('heading', { name: /Jugo de Naranja/ })).toBeVisible();
    await page.getByRole('button', { name: 'Botanas' }).click();
    await expect
      .poll(() => api.requests.some((r) => r.path === '/public/productos' && r.query['idCat'] === 'cat-botanas'))
      .toBe(true);
    await expect(page.getByRole('heading', { name: /Galletas de Avena/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Jugo de Naranja/ })).toHaveCount(0);
  });
});
