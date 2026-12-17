import { test, expect } from '@playwright/test';
import { ApiMock } from './support/mock-api';
import { EMPLEADO_ADMIN, EMPLEADO_CAJERO, SESSION_KEYS, seedCliente } from './support/fixtures';

test.describe('Autenticación, sesión y autorización por rol', () => {
  let api: ApiMock;

  test.beforeEach(async ({ page }) => {
    api = new ApiMock();
    await api.install(page);
    await page.route('**/api/caja/actual', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ caja: null }) }),
    );
  });

  test('ruta protegida sin sesión redirige al login', async ({ page }) => {
    await page.goto('/home');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: /Iniciar sesión/i })).toBeVisible();
  });

  test('login online de administrador, persistencia y logout', async ({ page }) => {
    api.on((req) => {
      if (req.method === 'POST' && req.path === '/auth/login') {
        const body = req.body as { correo?: string; password?: string };
        if (body.correo === 'admin@tienda.test' && body.password === 'ClaveSegura123!') {
          return { body: { token: 'jwt-admin-e2e', empleado: EMPLEADO_ADMIN } };
        }
        return { status: 401, body: { message: 'Credenciales inválidas' } };
      }
      if (req.method === 'GET' && req.path === '/auth/me') {
        return { body: { empleado: EMPLEADO_ADMIN } };
      }
      return undefined;
    });

    await page.goto('/login');
    const inputs = page.locator('ion-input input');
    await inputs.nth(0).fill('admin@tienda.test');
    await inputs.nth(1).fill('ClaveSegura123!');
    await page
      .getByRole('button', { name: /Iniciar sesión/i })
      .last()
      .click();

    await page.waitForURL('**/home');
    const guardada = await page.evaluate((key) => localStorage.getItem(key), SESSION_KEYS.empleado);
    expect(guardada).toContain('jwt-admin-e2e');
    expect(api.requests.some((r) => r.method === 'GET' && r.path === '/public/tienda')).toBe(true);

    await page.locator('button[title="Cerrar sesión"]:visible').first().click();
    await page.waitForURL('**/login');
    await expect.poll(async () => page.evaluate((key) => localStorage.getItem(key), SESSION_KEYS.empleado)).toBeNull();
  });

  test('credenciales inválidas muestran error y no crean sesión', async ({ page }) => {
    api.on((req) => {
      if (req.method === 'POST' && req.path === '/auth/login') {
        return { status: 401, body: { message: 'Correo o contraseña incorrectos' } };
      }
      return undefined;
    });

    await page.goto('/login');
    const inputs = page.locator('ion-input input');
    await inputs.nth(0).fill('admin@tienda.test');
    await inputs.nth(1).fill('incorrecta');
    await page
      .getByRole('button', { name: /Iniciar sesión/i })
      .last()
      .click();

    await expect(page.getByText('Correo o contraseña incorrectos').last()).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(async () => page.evaluate((key) => localStorage.getItem(key), SESSION_KEYS.empleado)).toBeNull();
  });

  test('cajero es redirigido a /cajero y no puede entrar a rutas de administrador', async ({ page }) => {
    api.on((req) => {
      if (req.method === 'POST' && req.path === '/auth/login') {
        return { body: { token: 'jwt-cajero-e2e', empleado: EMPLEADO_CAJERO } };
      }
      if (req.path === '/pos/productos') return { body: [] };
      if (req.path === '/fiados') return { body: [] };
      if (req.path === '/fiados/resumen') {
        return { body: { totalDeuda: 0, totalDeudores: 0, deudaPromedio: 0, topDeudores: [] } };
      }
      return undefined;
    });

    await page.goto('/login');
    const inputs = page.locator('ion-input input');
    await inputs.nth(0).fill('cajero@tienda.test');
    await inputs.nth(1).fill('ClaveSegura123!');
    await page
      .getByRole('button', { name: /Iniciar sesión/i })
      .last()
      .click();

    await page.waitForURL('**/cajero');
    await page.goto('/home');
    await page.waitForURL('**/cajero');
  });

  test('cliente guardado puede navegar el catálogo y cerrar sesión', async ({ page }) => {
    await seedCliente(page);
    await page.goto('/catalogo');
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(page.getByText(/¡Hola, Cliente!/)).toBeVisible();
    await page.locator('button[title="Cerrar sesión"]:visible').first().click();
    await page.waitForURL('**/login');
    await expect.poll(async () => page.evaluate((key) => localStorage.getItem(key), SESSION_KEYS.cliente)).toBeNull();
  });
});
