import { test, expect } from '@playwright/test';
import { ApiMock } from './support/mock-api';
import { EMPLEADO_ADMIN, EMPLEADO_CAJERO, seedEmpleado } from './support/fixtures';

interface CajaE2E {
  id: string;
  uuidSesionCaja: string;
  empleadoId: string;
  sucursalId: string;
  fechaHoraApertura: string;
  fondoInicial: number;
  fechaHoraCierre: string | null;
  totalVentas: number;
  totalEfectivo: number;
  totalTarjeta: number;
  totalTransferencia: number;
  totalFiado: number;
  totalIngresos: number;
  totalRetiros: number;
  efectivoEsperado: number;
  efectivoContado: number | null;
  diferencia: number;
  numeroVentas: number;
  estado: 'ABIERTA' | 'CERRADA';
  observaciones: string | null;
  empleado: string;
  nombreSuc: string;
}

const productoPos = {
  id: '1',
  nombre: 'Jugo de Naranja',
  precioVenta: 25,
  existencia: 10,
  codigoQR: 'QR-001',
  sku: 'SKU-001',
  imagen: null,
  tamano: '500 ml',
  presentacion: 'Botella',
  marca: 'Del Valle',
  categoria: 'Bebidas',
};

function ventaRegistrada(body: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(1000 + Math.floor(Math.random() * 1000)),
    uuid: body.uuidVenta,
    sesionCajaId: 'sesion-1',
    fecha: '2026-12-17',
    hora: '10:00',
    total: 30,
    metodoPago: body.metodoPago,
    montoRecibido: body.montoRecibido ?? null,
    cambio: body.metodoPago === 'EFECTIVO' ? 20 : 0,
    estado: 'COMPLETADA',
    cajero: { id: '2', nombre: 'Carla Cajera' },
    items: [],
  };
}

test.describe('POS: caja, ventas, nota extra, fiado y cierre', () => {
  let api: ApiMock;
  let caja: CajaE2E | null;
  let ventas: Array<Record<string, unknown>>;

  function resumenCaja(): CajaE2E {
    const totalEfectivo = ventas
      .filter((v) => v.metodoPago === 'EFECTIVO')
      .reduce((acc, v) => acc + Number(v.totalTotal ?? 30), 0);
    const base = caja as CajaE2E;
    return {
      ...base,
      totalVentas: ventas.reduce((acc, v) => acc + Number(v.totalTotal ?? 30), 0),
      totalEfectivo,
      totalTarjeta: ventas.filter((v) => v.metodoPago === 'TARJETA').length * 30,
      totalTransferencia: ventas.filter((v) => v.metodoPago === 'TRANSFERENCIA').length * 30,
      totalFiado: ventas.filter((v) => v.metodoPago === 'FIADO').length * 30,
      numeroVentas: ventas.length,
      efectivoEsperado: base.fondoInicial + totalEfectivo,
    };
  }

  test.beforeEach(async ({ page }) => {
    caja = null;
    ventas = [];
    api = new ApiMock();
    await api.install(page);
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/caja/actual') {
        return { body: { caja } };
      }
      if (req.method === 'POST' && req.path === '/caja/abrir') {
        const body = req.body as { fondoInicial: number };
        caja = {
          id: 'caja-1',
          uuidSesionCaja: 'sesion-1',
          empleadoId: '2',
          sucursalId: '1',
          fechaHoraApertura: '2026-12-17T10:00:00.000Z',
          fondoInicial: Number(body.fondoInicial),
          fechaHoraCierre: null,
          totalVentas: 0,
          totalEfectivo: 0,
          totalTarjeta: 0,
          totalTransferencia: 0,
          totalFiado: 0,
          totalIngresos: 0,
          totalRetiros: 0,
          efectivoEsperado: Number(body.fondoInicial),
          efectivoContado: null,
          diferencia: 0,
          numeroVentas: 0,
          estado: 'ABIERTA',
          observaciones: null,
          empleado: 'Carla Cajera',
          nombreSuc: 'Sucursal Centro',
        };
        return { body: caja };
      }
      if (req.method === 'GET' && req.path === '/pos/productos') return { body: [productoPos] };
      if (req.method === 'GET' && req.path === '/caja/movimientos') return { body: [] };
      if (req.method === 'GET' && req.path === '/fiados') {
        return {
          body: [
            {
              id: '10',
              idCliente: 10,
              nombreCompleto: 'Juana Pérez',
              nombre: 'Juana',
              telefono: '7221234567',
              saldoDeudor: 50,
            },
          ],
        };
      }
      if (req.method === 'POST' && req.path === '/ventas') {
        const body = req.body as Record<string, unknown>;
        const venta = ventaRegistrada(body);
        const conTotal = { ...venta, totalTotal: 30 };
        ventas.push(conTotal);
        return { status: 201, body: venta };
      }
      if (req.method === 'GET' && req.path === '/caja/actual/resumen') return { body: resumenCaja() };
      if (req.method === 'POST' && req.path === '/caja/cerrar') {
        const body = req.body as { efectivoContado: number; observaciones?: string };
        const resumen = resumenCaja();
        const cerrada: CajaE2E = {
          ...resumen,
          estado: 'CERRADA',
          fechaHoraCierre: '2026-12-17T20:00:00.000Z',
          efectivoContado: Number(body.efectivoContado),
          diferencia: Number(body.efectivoContado) - resumen.efectivoEsperado,
          observaciones: body.observaciones || null,
        };
        caja = null;
        return { body: cerrada };
      }
      return undefined;
    });
  });

  test('abre caja, vende efectivo con nota extra, tarjeta, transferencia, fiado y cierra caja', async ({ page }) => {
    await seedEmpleado(page, EMPLEADO_CAJERO);
    await page.goto('/cajero');

    await expect(page.getByRole('heading', { name: 'Apertura de caja' })).toBeVisible();
    await page.locator('#cajero-fondo-inicial').fill('500');
    await page.getByRole('button', { name: 'Confirmar Apertura' }).click();
    await expect.poll(() => api.requests.some((r) => r.method === 'POST' && r.path === '/caja/abrir')).toBe(true);
    await expect(page.getByRole('heading', { name: /Jugo de Naranja/ })).toBeVisible();

    // Venta 1: efectivo + nota extra
    await page.getByRole('button', { name: 'Agregar al ticket' }).click();
    await page.locator('#resumenVenta input[placeholder^="Concepto"]').fill('Chicles');
    await page.locator('#resumenVenta input[type="number"]').fill('5');
    await page.getByRole('button', { name: 'Cobrar Venta' }).click();
    const modalCobro = page.getByRole('dialog').filter({ hasText: 'Cobrar Venta' }).last();
    await expect(modalCobro).toBeVisible();
    await modalCobro.locator('input[type="number"]').first().fill('50');
    await expect(modalCobro.getByText('$20.00').first()).toBeVisible();
    await modalCobro.getByRole('button', { name: /Confirmar Pago/ }).click();
    await expect.poll(() => api.requests.filter((r) => r.path === '/ventas').length).toBe(1);
    await page.getByRole('button', { name: 'Nueva venta' }).click();
    const ventaEfectivo = api.requests.find((r) => r.method === 'POST' && r.path === '/ventas');
    expect(ventaEfectivo?.body).toMatchObject({
      items: [{ id: '1', cantidad: 1 }],
      metodoPago: 'EFECTIVO',
      montoRecibido: 50,
      nota: 'Chicles',
      montoNota: 5,
    });

    // Venta 2: tarjeta
    await page.getByRole('button', { name: 'Agregar al ticket' }).click();
    await page.getByRole('button', { name: 'Cobrar Venta' }).click();
    const modalTarjeta = page.getByRole('dialog').filter({ hasText: 'Cobrar Venta' }).last();
    await expect(modalTarjeta).toBeVisible();
    await modalTarjeta.getByRole('button', { name: /Tarjeta/ }).click();
    await modalTarjeta.getByRole('button', { name: /Confirmar Pago/ }).click();
    await expect.poll(() => api.requests.filter((r) => r.path === '/ventas').length).toBe(2);
    await page.getByRole('button', { name: 'Nueva venta' }).click();

    // Venta 3: transferencia
    await page.getByRole('button', { name: 'Agregar al ticket' }).click();
    await page.getByRole('button', { name: 'Cobrar Venta' }).click();
    const modalTransfer = page.getByRole('dialog').filter({ hasText: 'Cobrar Venta' }).last();
    await expect(modalTransfer).toBeVisible();
    await modalTransfer.getByRole('button', { name: /Transfer/ }).click();
    await modalTransfer.getByRole('button', { name: /Confirmar Pago/ }).click();
    await expect.poll(() => api.requests.filter((r) => r.path === '/ventas').length).toBe(3);
    await page.getByRole('button', { name: 'Nueva venta' }).click();

    // Venta 4: fiado
    await page.getByRole('button', { name: 'Agregar al ticket' }).click();
    const clienteSelect = page.locator('#resumenVenta app-custom-select');
    await clienteSelect.locator('button').first().click();
    const opcionJuana = clienteSelect.locator('button', { hasText: 'Juana Pérez' });
    await expect(opcionJuana).toBeVisible();
    await opcionJuana.dispatchEvent('click');
    await expect(page.getByRole('button', { name: 'Registrar Fiado' })).toBeVisible();
    await page.getByRole('button', { name: 'Registrar Fiado' }).click();
    const alerta = page.getByRole('dialog').filter({ hasText: 'Confirmar Venta Fiada' });
    await expect(alerta).toBeVisible();
    await alerta.getByRole('button', { name: 'Confirmar y Fiar' }).click();
    await expect.poll(() => api.requests.filter((r) => r.path === '/ventas').length).toBe(4);
    await page.getByRole('button', { name: 'Nueva venta' }).click();

    const ventasRemote = api.requests.filter((r) => r.method === 'POST' && r.path === '/ventas');
    expect(ventasRemote.map((r) => (r.body as { metodoPago: string }).metodoPago)).toEqual([
      'EFECTIVO',
      'TARJETA',
      'TRANSFERENCIA',
      'FIADO',
    ]);
    expect(ventasRemote[3].body).toMatchObject({ idCliente: 10, clienteNombre: 'Juana Pérez' });

    // Corte y cierre: esperado 500 + 30 efectivo = 530 => caja cuadrada
    await page.locator('button[title="Realizar corte de caja"]').click();
    const modalCorte = page.getByRole('dialog').filter({ hasText: 'Corte de caja' }).last();
    await expect(modalCorte).toBeVisible();
    await expect(modalCorte.getByText('Declaración y Conteo de Efectivo')).toBeVisible();
    await modalCorte.locator('input[type="number"]').first().fill('530');
    await modalCorte.locator('textarea').fill('Corte de prueba E2E');
    await modalCorte.getByRole('button', { name: /Cerrar Turno y Caja/ }).click();
    const dialogo = page.locator('div.fixed').filter({ hasText: 'Cerrar caja' }).last();
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole('button', { name: 'Cerrar caja', exact: true }).click();
    await expect.poll(() => api.requests.some((r) => r.method === 'POST' && r.path === '/caja/cerrar')).toBe(true);
    const cierreReq = api.requests.find((r) => r.method === 'POST' && r.path === '/caja/cerrar');
    expect(cierreReq?.body).toMatchObject({ efectivoContado: 530, observaciones: 'Corte de prueba E2E' });
    await expect(page.getByRole('heading', { name: 'CAJA CUADRADA' })).toBeVisible();
  });

  test('admin cancela una venta completada con motivo', async ({ page }) => {
    api.on((req) => {
      if (req.method === 'GET' && req.path === '/ventas/1') {
        return {
          body: {
            id: '1',
            uuid: 'venta-uuid-1',
            sesionCajaId: 'sesion-1',
            fecha: '2026-12-17',
            hora: '10:00',
            total: 30,
            metodoPago: 'EFECTIVO',
            montoRecibido: 50,
            cambio: 20,
            estado: 'COMPLETADA',
            fechaCancelacion: null,
            motivoCancelacion: null,
            cajeroCancela: null,
            origen: 'POS',
            cajero: { id: '2', nombre: 'Carla Cajera' },
            items: [
              {
                id: '1',
                productoId: '1',
                nombre: 'Jugo de Naranja',
                cantidad: 1,
                precioUnitario: 30,
                subtotal: 30,
              },
            ],
          },
        };
      }
      if (req.method === 'POST' && req.path === '/ventas/1/cancelar') {
        const body = req.body as { motivo: string };
        return {
          body: {
            message: 'Venta cancelada correctamente',
            venta: { id: '1', estado: 'CANCELADA', motivo: body.motivo },
          },
        };
      }
      return undefined;
    });

    await seedEmpleado(page, EMPLEADO_ADMIN);
    await page.goto('/ventas/1');
    await expect(page.getByRole('heading', { name: 'Folio #1' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar venta' }).click();
    const modal = page.getByRole('dialog').filter({ hasText: 'Cancelar venta #1' }).last();
    await expect(modal).toBeVisible();
    await modal.locator('textarea').fill('Error de cobro en caja');
    await modal.getByRole('button', { name: /Confirmar cancelación/ }).click();
    await expect
      .poll(() => api.requests.some((r) => r.method === 'POST' && r.path === '/ventas/1/cancelar'))
      .toBe(true);
    const cancelReq = api.requests.find((r) => r.method === 'POST' && r.path === '/ventas/1/cancelar');
    expect(cancelReq?.body).toMatchObject({ motivo: 'Error de cobro en caja' });
  });
});
