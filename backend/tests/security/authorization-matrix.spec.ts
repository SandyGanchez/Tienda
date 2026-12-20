import request from 'supertest';
import { app } from '../../src/app';
import { emitirSesionCliente, emitirSesionEmpleado } from '../../src/utils/security';
import { authRepository } from '../../src/db/repositories/auth.repository';
import { productoRepository } from '../../src/db/repositories/producto.repository';
import { catalogoRepository } from '../../src/db/repositories/catalogo.repository';
import { sucursalRepository } from '../../src/db/repositories/sucursal.repository';
import { empleadoRepository } from '../../src/db/repositories/empleado.repository';
import { configuracionRepository } from '../../src/db/repositories/configuracion.repository';
import { pedidoRepository } from '../../src/db/repositories/pedido.repository';
import { ventaRepository } from '../../src/db/repositories/venta.repository';
import { cajaRepository } from '../../src/db/repositories/caja.repository';
import { fiadoRepository } from '../../src/db/repositories/fiado.repository';
import { clienteRepository } from '../../src/db/repositories/cliente.repository';
import { mermaRepository } from '../../src/db/repositories/merma.repository';

const tokenAdmin = emitirSesionEmpleado({ idEmp: 1 });
const tokenCajero = emitirSesionEmpleado({ idEmp: 2 });
const tokenSinRol = emitirSesionEmpleado({ idEmp: 3 });
const tokenCliente = emitirSesionCliente({ idCliente: 10 });

function empleadoBase(idEmp: number, cargo: string | null) {
  return {
    idEmp,
    idCargo: cargo ? 1 : 0,
    estadoEmp: true,
    cargoNombre: cargo || undefined,
    cargo: cargo || undefined,
    idSuc: 1,
    nombreEmp: 'Empleado',
    apellidoPatEmp: 'Prueba',
    correoEmp: `emp${idEmp}@tienda.com`,
    contrasenaHash: 'hash',
  };
}

describe('Matriz de autorización por endpoint y rol', () => {
  beforeEach(() => {
    jest.spyOn(authRepository, 'findEmpleadoById').mockImplementation(async (idEmp: number) => {
      if (idEmp === 1) return empleadoBase(1, 'ADMINISTRADOR');
      if (idEmp === 2) return empleadoBase(2, 'CAJERO');
      if (idEmp === 3) return empleadoBase(3, null);
      return null;
    });
    jest.spyOn(authRepository, 'findClienteById').mockResolvedValue({
      idCliente: 10,
      nombreCliente: 'Cliente',
      estadoCliente: true,
      correoCliente: 'cliente@tienda.com',
    });

    jest.spyOn(productoRepository, 'listProductos').mockResolvedValue([]);
    jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([]);
    jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([]);
    jest.spyOn(catalogoRepository, 'listCargos').mockResolvedValue([]);
    jest.spyOn(sucursalRepository, 'getById').mockResolvedValue(null);
    jest.spyOn(sucursalRepository, 'getPublic').mockResolvedValue([]);
    jest.spyOn(empleadoRepository, 'listEmpleados').mockResolvedValue([]);
    jest.spyOn(configuracionRepository, 'getConfiguracion').mockResolvedValue(null);
    jest.spyOn(pedidoRepository, 'listPedidosExpirados').mockResolvedValue([]);
    jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValue([]);
    jest.spyOn(pedidoRepository, 'listPedidosCliente').mockResolvedValue([]);
    jest.spyOn(ventaRepository, 'listVentas').mockResolvedValue([]);
    jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(null);
    jest.spyOn(fiadoRepository, 'listClientesDeudores').mockResolvedValue([]);
    jest.spyOn(clienteRepository, 'listarClientes').mockResolvedValue([]);
    jest.spyOn(mermaRepository, 'listMermas').mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const rutasAdmin = [
    '/productos',
    '/marca',
    '/categoria',
    '/sucursal',
    '/cargos',
    '/empleados',
    '/clientes',
    '/configuracion/transferencia',
    '/admin/pedidos',
  ];

  it.each(rutasAdmin)('ruta admin %s: 401 sin token/cliente, 403 cajero, 200 admin', async (ruta) => {
    expect((await request(app).get(ruta)).status).toBe(401);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenCliente}`)).status).toBe(401);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenCajero}`)).status).toBe(403);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenAdmin}`)).status).toBe(200);
  });

  const rutasPos = ['/pos/productos', '/ventas', '/caja/actual', '/fiados', '/mermas'];

  it.each(rutasPos)('ruta POS %s: 401 sin token/cliente, 200 admin y cajero', async (ruta) => {
    expect((await request(app).get(ruta)).status).toBe(401);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenCliente}`)).status).toBe(401);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenAdmin}`)).status).toBe(200);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenCajero}`)).status).toBe(200);
  });

  const rutasCliente = ['/cliente/configuracion-transferencia', '/cliente/pedidos'];

  it.each(rutasCliente)('ruta cliente %s: solo JWT de cliente', async (ruta) => {
    expect((await request(app).get(ruta)).status).toBe(401);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenAdmin}`)).status).toBe(401);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenCajero}`)).status).toBe(401);
    expect((await request(app).get(ruta).set('Authorization', `Bearer ${tokenCliente}`)).status).toBe(200);
  });

  it('empleado sin rol autorizado recibe 403 incluso con JWT válido (sin default ADMINISTRADOR)', async () => {
    const res = await request(app).get('/ventas').set('Authorization', `Bearer ${tokenSinRol}`);
    expect(res.status).toBe(403);
  });

  it('rutas públicas permanecen accesibles sin sesión', async () => {
    expect((await request(app).get('/public/productos')).status).toBe(200);
    jest
      .spyOn(productoRepository, 'listProductosPage')
      .mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    expect((await request(app).get('/public/productos?limit=16')).status).toBe(200);
    expect((await request(app).get('/public/tienda')).status).toBe(200);
  });
});
