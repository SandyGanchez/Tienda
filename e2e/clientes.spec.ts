import { test, expect } from '@playwright/test';
import { ApiMock } from './support/mock-api';
import { EMPLEADO_ADMIN, clienteAdmin, seedEmpleado } from './support/fixtures';

test.describe('Admin: Clientes', () => {
  let api: ApiMock;
  let clientes: Array<Record<string, unknown>>;
  let siguienteId: number;

  test.beforeEach(async ({ page }) => {
    clientes = [
      clienteAdmin(),
      clienteAdmin({
        id: '11',
        nombreCompleto: 'Pedro Ramírez',
        nombre: 'Pedro',
        apellidoPat: 'Ramírez',
        apellidoMat: null,
        correo: null,
        telefono: '7779876543',
        direccion: null,
        saldoDeudor: 0,
        limiteCredito: null,
        estado: false,
        fechaRegistro: '2026-02-11T10:00:00.000Z',
        ultimoCargo: null,
      }),
      clienteAdmin({
        id: '12',
        nombreCompleto: 'Ana López',
        nombre: 'Ana',
        apellidoPat: 'López',
        apellidoMat: null,
        correo: 'ana@gmail.com',
        telefono: '7771112233',
        direccion: null,
        saldoDeudor: 150,
        limiteCredito: 500,
        esClienteApp: true,
        ultimoAcceso: '2026-12-18T08:00:00.000Z',
      }),
    ];
    siguienteId = 13;

    api = new ApiMock();
    await api.install(page);
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/clientes') {
        return { body: clientes };
      }

      if (req.method === 'POST' && req.path === '/clientes') {
        const body = req.body as Record<string, unknown>;
        const id = String(siguienteId++);
        const nombre = String(body['nombreCliente'] || '');
        const apellidoPat = body['apellidoPatCliente'] ? String(body['apellidoPatCliente']) : null;
        const apellidoMat = body['apellidoMatCliente'] ? String(body['apellidoMatCliente']) : null;
        const creado = clienteAdmin({
          id,
          nombreCompleto: [nombre, apellidoPat, apellidoMat].filter(Boolean).join(' '),
          nombre,
          apellidoPat,
          apellidoMat,
          correo: body['correoCliente'] ? String(body['correoCliente']) : null,
          telefono: String(body['telefono'] || ''),
          direccion: body['direccion'] ? String(body['direccion']) : null,
          notas: body['notas'] ? String(body['notas']) : null,
          saldoDeudor: Number(body['deudaInicial'] || 0),
          limiteCredito: body['limiteCredito'] ?? null,
          estado: true,
          fechaRegistro: '2026-12-19T10:00:00.000Z',
        });
        clientes = [...clientes, creado];
        return { status: 201, body: creado };
      }

      const estadoMatch = req.path.match(/^\/clientes\/([^/]+)\/estado$/);
      if (req.method === 'PATCH' && estadoMatch) {
        const id = estadoMatch[1];
        const body = req.body as Record<string, unknown>;
        const actual = clientes.find((cliente) => cliente['id'] === id);
        if (!actual) return { status: 404, body: { message: 'Cliente no encontrado' } };
        const actualizado = { ...actual, estado: Boolean(body['estado']) };
        clientes = clientes.map((cliente) => (cliente['id'] === id ? actualizado : cliente));
        return { body: actualizado };
      }

      const clienteMatch = req.path.match(/^\/clientes\/([^/]+)$/);
      if (req.method === 'PUT' && clienteMatch) {
        const id = clienteMatch[1];
        const body = req.body as Record<string, unknown>;
        const actual = clientes.find((cliente) => cliente['id'] === id);
        if (!actual) return { status: 404, body: { message: 'Cliente no encontrado' } };
        const nombre = String(body['nombreCliente'] || '');
        const apellidoPat = body['apellidoPatCliente'] ? String(body['apellidoPatCliente']) : null;
        const apellidoMat = body['apellidoMatCliente'] ? String(body['apellidoMatCliente']) : null;
        const actualizado = {
          ...actual,
          nombre,
          apellidoPat,
          apellidoMat,
          nombreCompleto: [nombre, apellidoPat, apellidoMat].filter(Boolean).join(' '),
          correo: body['correoCliente'] ? String(body['correoCliente']) : null,
          telefono: String(body['telefono'] || ''),
          direccion: body['direccion'] ? String(body['direccion']) : null,
          notas: body['notas'] ? String(body['notas']) : null,
          limiteCredito: body['limiteCredito'] ?? null,
        };
        clientes = clientes.map((cliente) => (cliente['id'] === id ? actualizado : cliente));
        return { body: actualizado };
      }

      return undefined;
    });
  });

  test('lista clientes, muestra KPIs y filtra por estado, adeudo y búsqueda', async ({ page }) => {
    await seedEmpleado(page, EMPLEADO_ADMIN);
    await page.goto('/clientes');

    await expect(page.getByRole('heading', { name: 'Martha González Ruiz' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pedro Ramírez' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ana López' })).toBeVisible();

    const kpiTotal = page.locator('article').filter({ hasText: 'Total clientes' });
    await expect(kpiTotal).toContainText('3');

    const kpiConAdeudo = page.locator('article').filter({ hasText: 'Con adeudo' });
    await expect(kpiConAdeudo).toContainText('2');

    await kpiConAdeudo.click();
    await expect(page.getByRole('heading', { name: 'Pedro Ramírez' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Martha González Ruiz' })).toBeVisible();

    await page.locator('article').filter({ hasText: 'Inactivos' }).click();
    await expect(page.getByRole('heading', { name: 'Pedro Ramírez' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Martha González Ruiz' })).toHaveCount(0);

    await page.getByPlaceholder('Buscar por nombre, teléfono, correo o dirección...').fill('ana');
    await expect(page.getByRole('heading', { name: 'Sin resultados' })).toBeVisible();

    await page.getByRole('button', { name: 'Limpiar filtros' }).click();
    await expect(page.getByRole('heading', { name: 'Ana López' })).toBeVisible();

    await page.getByPlaceholder('Buscar por nombre, teléfono, correo o dirección...').fill('ana lopez');
    await expect(page.getByRole('heading', { name: 'Ana López' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Martha González Ruiz' })).toHaveCount(0);
  });

  test('registra, edita y cambia el estado de un cliente', async ({ page }) => {
    await seedEmpleado(page, EMPLEADO_ADMIN);
    await page.goto('/clientes');
    await expect(page.getByRole('heading', { name: 'Martha González Ruiz' })).toBeVisible();

    await page.getByRole('button', { name: 'Nuevo cliente' }).click();
    const modalNuevo = page.getByRole('dialog', { name: 'Registrar Nuevo Cliente' });
    await expect(modalNuevo).toBeVisible();
    await modalNuevo.locator('input[placeholder="Ej: Doña Martha, Pedro, Carmen..."]').fill('Lucía');
    await modalNuevo.locator('input[placeholder="Ej: González"]').fill('Hernández');
    await modalNuevo.locator('input[placeholder="7771234567"]').fill('7775551234');
    await modalNuevo.locator('input[placeholder="cliente@ejemplo.com"]').fill('lucia@ejemplo.com');
    await modalNuevo.locator('input[placeholder="0.00 (sin límite si está vacío)"]').fill('1200');
    await modalNuevo.locator('input[placeholder="0.00 (deuda previa de libreta)"]').fill('250');
    await modalNuevo.locator('input[placeholder="Calle, número, colonia..."]').fill('Calle Nueva 45');
    await modalNuevo.getByRole('button', { name: 'Registrar cliente' }).click();

    await expect.poll(() => api.requests.some((r) => r.method === 'POST' && r.path === '/clientes')).toBe(true);
    const post = api.requests.find((r) => r.method === 'POST' && r.path === '/clientes');
    expect(post?.body).toMatchObject({
      nombreCliente: 'Lucía',
      apellidoPatCliente: 'Hernández',
      telefono: '7775551234',
      correoCliente: 'lucia@ejemplo.com',
      limiteCredito: 1200,
      deudaInicial: 250,
      direccion: 'Calle Nueva 45',
    });
    await expect(modalNuevo).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Lucía Hernández' })).toBeVisible();

    const tarjeta = page.locator('article', { hasText: 'Lucía Hernández' });
    await expect(tarjeta.getByText('$250.00')).toBeVisible();
    await tarjeta.getByRole('button', { name: 'Editar' }).click();

    const modalEditar = page.getByRole('dialog', { name: 'Editar cliente' });
    await expect(modalEditar).toBeVisible();
    await expect(modalEditar.getByText('Saldo pendiente actual')).toBeVisible();
    await expect(modalEditar.locator('input[placeholder="0.00 (deuda previa de libreta)"]')).toHaveCount(0);
    await modalEditar.locator('input[placeholder="Ej: González"]').fill('Márquez');
    await modalEditar.locator('input[placeholder="0.00 (sin límite si está vacío)"]').fill('2000');
    await modalEditar.getByRole('button', { name: 'Guardar cambios' }).click();

    await expect.poll(() => api.requests.some((r) => r.method === 'PUT' && r.path === '/clientes/13')).toBe(true);
    const put = api.requests.find((r) => r.method === 'PUT' && r.path === '/clientes/13');
    expect(put?.body).toMatchObject({
      nombreCliente: 'Lucía',
      apellidoPatCliente: 'Márquez',
      telefono: '7775551234',
      limiteCredito: 2000,
    });
    expect((put?.body as Record<string, unknown>)['deudaInicial']).toBeUndefined();
    await expect(modalEditar).toHaveCount(0);

    const tarjetaEditada = page.locator('article', { hasText: 'Lucía Márquez' });
    await expect(tarjetaEditada.getByRole('heading', { name: 'Lucía Márquez' })).toBeVisible();
    await expect(tarjetaEditada.getByText('Límite: $2,000.00')).toBeVisible();

    await tarjetaEditada.getByRole('button', { name: 'Desactivar' }).click();
    const dialogDesactivar = page.getByRole('dialog', { name: 'Desactivar cliente' });
    await expect(dialogDesactivar).toBeVisible();
    await dialogDesactivar.getByRole('button', { name: 'Desactivar', exact: true }).click();

    await expect
      .poll(() => api.requests.some((r) => r.method === 'PATCH' && r.path === '/clientes/13/estado'))
      .toBe(true);
    const patchDesactivar = api.requests.find((r) => r.method === 'PATCH' && r.path === '/clientes/13/estado');
    expect(patchDesactivar?.body).toEqual({ estado: false });
    await expect(tarjetaEditada.getByText('Inactivo', { exact: true })).toBeVisible();
    await expect(tarjetaEditada.getByRole('button', { name: 'Activar' })).toBeVisible();

    await tarjetaEditada.getByRole('button', { name: 'Activar' }).click();
    const dialogActivar = page.getByRole('dialog', { name: 'Activar cliente' });
    await expect(dialogActivar).toBeVisible();
    await dialogActivar.getByRole('button', { name: 'Activar', exact: true }).click();

    await expect
      .poll(() => api.requests.filter((r) => r.method === 'PATCH' && r.path === '/clientes/13/estado').length)
      .toBe(2);
    const patches = api.requests.filter((r) => r.method === 'PATCH' && r.path === '/clientes/13/estado');
    expect(patches[1]?.body).toEqual({ estado: true });
    await expect(tarjetaEditada.getByRole('button', { name: 'Desactivar' })).toBeVisible();
  });
});
