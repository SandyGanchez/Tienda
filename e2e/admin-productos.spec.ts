import { test, expect } from '@playwright/test';
import { ApiMock } from './support/mock-api';
import { EMPLEADO_ADMIN, productoAdmin, seedEmpleado } from './support/fixtures';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n1cAAAAASUVORK5CYII=',
  'base64',
);

test.describe('Admin: CRUD de productos con imagen', () => {
  let api: ApiMock;
  let productos: Array<Record<string, unknown>>;

  test.beforeEach(async ({ page }) => {
    productos = [productoAdmin()];
    api = new ApiMock();
    await api.install(page);
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/productos') return { body: productos };
      if (req.method === 'GET' && req.path === '/marca') {
        return { body: [{ id: 1, nombre: 'Del Valle', descripcion: 'Marca de prueba' }] };
      }
      if (req.method === 'GET' && req.path === '/categoria') {
        return { body: [{ id: 1, nombre: 'Bebidas', descripcion: 'Categoría de prueba' }] };
      }
      if (req.method === 'POST' && req.path === '/productos') {
        const body = req.body as Record<string, unknown>;
        const creado = productoAdmin({
          id: '2',
          uuid: 'prod-2',
          nombre: body.nombre,
          precioVenta: body.precio,
          costo: body.costo,
          existencia: body.existencia,
          stockMinimo: body.stockMinimo,
          tamano: body.tamano || '',
          presentacion: body.presentacion || '',
          codigoQR: body.codigoQR || 'QR-002',
          sku: body.sku || 'SKU-002',
          imagen: null,
          categoria: { id: 1, nombre: 'Bebidas' },
          marca: { id: 1, nombre: 'Del Valle' },
        });
        productos = [...productos, creado];
        return { status: 201, body: creado };
      }
      if (req.method === 'POST' && req.path === '/productos/2/presign-imagen') {
        return {
          body: {
            uploadUrl: '/mock-s3/upload',
            key: 'uploads/productos/2/foto.png',
            publicUrl: 'https://cdn.test/uploads/productos/2/foto.png',
          },
        };
      }
      if (req.method === 'POST' && req.path === '/productos/2/confirmar-imagen') {
        const actual = productos.find((p) => p.id === '2') as Record<string, unknown>;
        const actualizado = { ...actual, imagen: 'uploads/productos/2/foto.png' };
        productos = productos.map((p) => (p.id === '2' ? actualizado : p));
        return { body: actualizado };
      }
      if (req.method === 'PUT' && req.path === '/productos/2') {
        const body = req.body as Record<string, unknown>;
        const actual = productos.find((p) => p.id === '2') as Record<string, unknown>;
        const actualizado = { ...actual, ...body, precioVenta: body.precio, nombre: body.nombre };
        productos = productos.map((p) => (p.id === '2' ? actualizado : p));
        return { body: actualizado };
      }
      if (req.method === 'DELETE' && req.path === '/productos/2') {
        productos = productos.filter((p) => p.id !== '2');
        return { body: { message: 'Producto eliminado correctamente' } };
      }
      return undefined;
    });
    await page.route('**/mock-s3/upload', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
    );
  });

  test('crea producto con foto, edita precio y elimina', async ({ page }) => {
    await seedEmpleado(page, EMPLEADO_ADMIN);
    await page.goto('/productos');

    await expect(page.getByRole('heading', { name: 'Jugo de Naranja' })).toBeVisible();
    await page.locator('button.fixed').click();
    await page.getByRole('button', { name: /Producto individual/ }).click();
    const modal = page.getByRole('dialog').filter({ hasText: 'Nuevo producto' }).last();
    await expect(modal).toBeVisible();
    await modal.locator('input[placeholder="Escanea o escribe el código"]').fill('QR-GALLETA-1');
    await modal.locator('input[placeholder="Ej. 1L, 500g"]').fill('200 g');
    await modal.locator('input[placeholder="Ej. Lata, Botella"]').fill('Caja');
    await modal.locator('input[type="text"]').nth(3).fill('Galletas de Avena');
    const numeros = modal.locator('input[type="number"]');
    await numeros.nth(0).fill('22');
    await numeros.nth(1).fill('12');
    await numeros.nth(2).fill('8');
    await numeros.nth(3).fill('2');

    const selects = modal.locator('app-custom-select');
    await selects.nth(0).locator('button').first().click();
    await modal.getByRole('button', { name: 'Bebidas', exact: true }).click();
    await selects.nth(1).locator('button').first().click();
    await modal.getByRole('button', { name: 'Del Valle', exact: true }).click();

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      modal.getByRole('button', { name: /Elegir imagen/ }).click(),
    ]);
    await chooser.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG_1X1 });

    await modal.getByRole('button', { name: /Guardar Producto/ }).click();

    await expect(page.getByRole('heading', { name: 'Galletas de Avena' })).toBeVisible();
    const post = api.requests.find((r) => r.method === 'POST' && r.path === '/productos');
    expect(post?.body).toMatchObject({
      nombre: 'Galletas de Avena',
      precio: 22,
      costo: 12,
      existencia: 8,
      stockMinimo: 2,
      tamano: '200 g',
      presentacion: 'Caja',
    });
    expect(api.requests.some((r) => r.path === '/productos/2/presign-imagen')).toBe(true);
    expect(api.requests.some((r) => r.path === '/productos/2/confirmar-imagen')).toBe(true);

    const tarjeta = page.locator('article', { hasText: 'Galletas de Avena' });
    await tarjeta.locator('button[title="Editar producto"]').click();
    const modalEdicion = page.getByRole('dialog').filter({ hasText: 'Editar producto' }).last();
    await expect(modalEdicion).toBeVisible();
    await modalEdicion.locator('input[type="number"]').nth(0).fill('24');
    await modalEdicion.getByRole('button', { name: /Guardar Producto/ }).click();
    await expect.poll(() => api.requests.some((r) => r.method === 'PUT' && r.path === '/productos/2')).toBe(true);
    await expect(page.locator('article', { hasText: 'Galletas de Avena' }).getByText('$24.00')).toBeVisible();

    await page
      .locator('article', { hasText: 'Galletas de Avena' })
      .locator('button[title="Eliminar producto"]')
      .click();
    await expect(page.getByRole('heading', { name: 'Eliminar producto' })).toBeVisible();
    await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
    await expect.poll(() => api.requests.some((r) => r.method === 'DELETE' && r.path === '/productos/2')).toBe(true);
    await expect(page.getByRole('heading', { name: 'Galletas de Avena' })).toHaveCount(0);
  });
});
