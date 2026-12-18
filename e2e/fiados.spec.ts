import { test, expect } from '@playwright/test';
import { ApiMock } from './support/mock-api';
import { EMPLEADO_ADMIN, seedEmpleado } from './support/fixtures';

test.describe('Fiados: listado, filtros, abono e historial', () => {
  let api: ApiMock;
  let deudores: Array<Record<string, unknown>>;

  test.beforeEach(async ({ page }) => {
    deudores = [
      {
        id: '10',
        idCliente: 10,
        nombreCompleto: 'Juana Pérez',
        nombre: 'Juana',
        telefono: '7221234567',
        saldoDeudor: 150,
        limiteCredito: 500,
        ultimoCargo: '2026-12-10T12:00:00.000Z',
      },
      {
        id: '11',
        idCliente: 11,
        nombreCompleto: 'Pedro López',
        nombre: 'Pedro',
        telefono: '7227654321',
        saldoDeudor: 0,
        limiteCredito: 300,
      },
    ];
    api = new ApiMock();
    await api.install(page);
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/fiados') {
        return { body: deudores };
      }
      if (req.method === 'GET' && req.path === '/fiados/resumen') {
        const conDeuda = deudores.filter((d) => Number(d.saldoDeudor) > 0);
        const totalDeuda = conDeuda.reduce((acc, d) => acc + Number(d.saldoDeudor), 0);
        return {
          body: {
            totalDeuda,
            totalDeudores: conDeuda.length,
            deudaPromedio: conDeuda.length ? totalDeuda / conDeuda.length : 0,
            topDeudores: conDeuda,
          },
        };
      }
      if (req.method === 'GET' && req.path === '/fiados/10/cuenta') {
        return {
          body: {
            cliente: deudores[0],
            movimientos: [
              {
                id: 'mov-1',
                idMov: 1,
                clienteId: '10',
                idCliente: 10,
                clienteNombre: 'Juana Pérez',
                tipo: 'CARGO',
                monto: 150,
                saldoAnterior: 0,
                saldoNuevo: 150,
                concepto: 'Mercancía fiada sin ticket',
                empleadoNombre: 'Ana Admin',
                fechaHora: '2026-12-10T12:00:00.000Z',
                fecha: '2026-12-10',
              },
            ],
          },
        };
      }
      if (req.method === 'POST' && req.path === '/fiados/10/abono') {
        const body = req.body as { monto: number; metodoPago: string; concepto?: string };
        const actual = deudores[0];
        const nuevoSaldo = Number(actual.saldoDeudor) - Number(body.monto);
        deudores[0] = { ...actual, saldoDeudor: nuevoSaldo, ultimoAbono: '2026-12-17T10:00:00.000Z' };
        return {
          body: {
            abono: {
              id: 'mov-2',
              idMov: 2,
              clienteId: '10',
              idCliente: 10,
              clienteNombre: 'Juana Pérez',
              tipo: 'ABONO',
              monto: body.monto,
              saldoAnterior: 150,
              saldoNuevo: nuevoSaldo,
              concepto: body.concepto || 'Abono',
              empleadoNombre: 'Ana Admin',
              fechaHora: '2026-12-17T10:00:00.000Z',
              fecha: '2026-12-17',
            },
            nuevoSaldo,
            mensaje: 'Abono registrado con éxito',
          },
        };
      }
      return undefined;
    });
  });

  test('muestra deudores, filtra y registra un abono con efectivo', async ({ page }) => {
    await seedEmpleado(page, EMPLEADO_ADMIN);
    await page.goto('/fiados');

    await expect(page.getByRole('heading', { name: 'La Libreta de Fiados' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Juana Pérez' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pedro López' })).toBeVisible();

    await page.getByRole('button', { name: /Con Deuda/ }).click();
    await expect(page.getByRole('heading', { name: 'Pedro López' })).toHaveCount(0);

    await page.getByPlaceholder(/Buscar por nombre del vecino/).fill('pedro');
    await expect(page.getByRole('heading', { name: 'Juana Pérez' })).toHaveCount(0);
    await page.getByPlaceholder(/Buscar por nombre del vecino/).fill('');
    await page.getByRole('button', { name: /Todos/ }).click();

    const tarjetaJuana = page.locator('article', { hasText: 'Juana Pérez' });
    await tarjetaJuana.getByRole('button', { name: 'Abonar' }).click();
    await expect(page.getByRole('heading', { name: 'Registrar Abono' })).toBeVisible();

    const modalAbono = page.locator('div.fixed', { hasText: 'Registrar Abono' }).last();
    await modalAbono.locator('input[type="number"]').fill('50');
    await modalAbono.getByRole('button', { name: /Aplicar Abono/ }).click();

    await expect.poll(() => api.requests.some((r) => r.method === 'POST' && r.path === '/fiados/10/abono')).toBe(true);
    const abonoReq = api.requests.find((r) => r.method === 'POST' && r.path === '/fiados/10/abono');
    expect(abonoReq?.body).toMatchObject({ monto: 50, metodoPago: 'EFECTIVO' });
    await expect(tarjetaJuana.getByText('$100.00')).toBeVisible();
  });

  test('abre el estado de cuenta con el historial de movimientos', async ({ page }) => {
    await seedEmpleado(page, EMPLEADO_ADMIN);
    await page.goto('/fiados');
    const tarjetaJuana = page.locator('article', { hasText: 'Juana Pérez' });
    await tarjetaJuana.locator('button[title="Ver estado de cuenta y compras a crédito"]').click();

    await expect(page.getByRole('heading', { name: 'Estado de Cuenta' })).toBeVisible();
    await expect(page.getByText('Mercancía fiada sin ticket')).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar' }).last().click();
    await expect(page.getByRole('heading', { name: 'Estado de Cuenta' })).toHaveCount(0);
  });
});
