import { abrirCajaSchema, cerrarCajaSchema, movimientoCajaSchema } from '../../src/schemas/caja.schema';
import { loginEmpleadoSchema } from '../../src/schemas/auth.schema';
import { crearPedidoSchema } from '../../src/schemas/pedido.schema';
import { crearProductoSchema, actualizarProductoSchema } from '../../src/schemas/producto.schema';
import { crearVentaSchema } from '../../src/schemas/venta.schema';
import { registrarAbonoSchema, registrarCargoSchema, clienteRapidoSchema } from '../../src/schemas/fiado.schema';

const uuid = '11111111-1111-4111-8111-111111111111';

describe('Contratos Zod frontend/backend (Fase 7)', () => {
  it('acepta el login y rechaza correo inválido o contraseña vacía', () => {
    expect(loginEmpleadoSchema.safeParse({ correo: 'admin@tienda.test', password: 'ClaveSegura123!' }).success).toBe(
      true,
    );
    expect(loginEmpleadoSchema.safeParse({ correo: 'no-es-correo', password: 'x' }).success).toBe(false);
    expect(loginEmpleadoSchema.safeParse({ correo: 'admin@tienda.test', password: '' }).success).toBe(false);
  });

  it('acepta el payload de pedido del catálogo y rechaza pedidos vacíos', () => {
    expect(crearPedidoSchema.safeParse({ uuidPedido: uuid, items: [{ id: '1', cantidad: 1 }] }).success).toBe(true);
    expect(crearPedidoSchema.safeParse({ uuidPedido: uuid, items: [] }).success).toBe(false);
    expect(crearPedidoSchema.safeParse({ uuidPedido: 'corto', items: [{ id: '1', cantidad: 1 }] }).success).toBe(false);
  });

  it('acepta ventas POS de todos los métodos y nota extra; valida reglas de negocio', () => {
    const base = { uuidVenta: uuid, items: [{ id: '1', cantidad: 2 }], montoRecibido: 50 };
    for (const metodoPago of ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA']) {
      expect(crearVentaSchema.safeParse({ ...base, metodoPago }).success).toBe(true);
    }
    expect(
      crearVentaSchema.safeParse({
        uuidVenta: uuid,
        metodoPago: 'FIADO',
        idCliente: 10,
        clienteNombre: 'Juana Pérez',
        items: [{ id: '1', cantidad: 1 }],
      }).success,
    ).toBe(true);
    expect(
      crearVentaSchema.safeParse({
        uuidVenta: uuid,
        metodoPago: 'FIADO',
        items: [{ id: '1', cantidad: 1 }],
      }).success,
    ).toBe(false);
    expect(
      crearVentaSchema.safeParse({
        uuidVenta: uuid,
        metodoPago: 'EFECTIVO',
        items: [],
        nota: 'Chicles',
        montoNota: 5,
      }).success,
    ).toBe(true);
    expect(crearVentaSchema.safeParse({ uuidVenta: uuid, metodoPago: 'EFECTIVO', items: [] }).success).toBe(false);
  });

  it('acepta alta/edición de producto con imagen presign y rechaza payloads inválidos', () => {
    const producto = {
      nombre: 'Galletas de Avena',
      precio: 22,
      costo: 12,
      existencia: 8,
      stockMinimo: 2,
      tamano: '200 g',
      presentacion: 'Caja',
      tipo: 'Galleta',
      imagen: null,
      idMarca: 1,
      idCat: 1,
    };
    expect(crearProductoSchema.safeParse(producto).success).toBe(true);
    expect(actualizarProductoSchema.safeParse({ precio: 24 }).success).toBe(true);
    expect(crearProductoSchema.safeParse({ ...producto, nombre: '' }).success).toBe(false);
    expect(crearProductoSchema.safeParse({ ...producto, precio: -1 }).success).toBe(false);
    expect(crearProductoSchema.safeParse({ ...producto, existencia: 1.5 }).success).toBe(false);
  });

  it('acepta contratos de caja (apertura, cierre y movimiento) y rechaza montos inválidos', () => {
    expect(abrirCajaSchema.safeParse({ uuidSesionCaja: uuid, fondoInicial: 500 }).success).toBe(true);
    expect(abrirCajaSchema.safeParse({ uuidSesionCaja: uuid, fondoInicial: -1 }).success).toBe(false);
    expect(cerrarCajaSchema.safeParse({ efectivoContado: 530, observaciones: 'Corte E2E' }).success).toBe(true);
    expect(
      movimientoCajaSchema.safeParse({
        uuidMovimientoCaja: uuid,
        tipoMovimiento: 'INGRESO',
        monto: 50,
        concepto: 'Cambio',
      }).success,
    ).toBe(true);
    expect(
      movimientoCajaSchema.safeParse({ uuidMovimientoCaja: uuid, tipoMovimiento: 'OTRO', monto: 50, concepto: 'x' })
        .success,
    ).toBe(false);
    expect(
      movimientoCajaSchema.safeParse({ uuidMovimientoCaja: uuid, tipoMovimiento: 'RETIRO', monto: 0, concepto: 'x' })
        .success,
    ).toBe(false);
  });

  it('acepta contratos de fiados (abono, cargo y cliente rápido)', () => {
    expect(registrarAbonoSchema.safeParse({ uuidAbono: uuid, monto: 50, metodoPago: 'EFECTIVO' }).success).toBe(true);
    expect(registrarAbonoSchema.safeParse({ monto: 0, metodoPago: 'EFECTIVO' }).success).toBe(false);
    expect(registrarCargoSchema.safeParse({ monto: 100, concepto: 'Préstamo en efectivo' }).success).toBe(true);
    expect(registrarCargoSchema.safeParse({ monto: 100, concepto: '' }).success).toBe(false);
    expect(
      clienteRapidoSchema.safeParse({
        nombreCliente: 'Juana',
        telefono: '7221234567',
        limiteCredito: 500,
      }).success,
    ).toBe(true);
    expect(clienteRapidoSchema.safeParse({ nombreCliente: 'J', telefono: '123' }).success).toBe(false);
  });
});
