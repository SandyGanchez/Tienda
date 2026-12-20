import request from 'supertest';
import { app } from '../src/app';
import { emitirSesionCliente, emitirSesionEmpleado } from '../src/utils/security';
import { pedidosService } from '../src/modules/pedidos/pedidos.service';
import { authRepository } from '../src/db/repositories/auth.repository';
import { sucursalRepository } from '../src/db/repositories/sucursal.repository';
import { catalogoRepository } from '../src/db/repositories/catalogo.repository';
import { productoRepository } from '../src/db/repositories/producto.repository';
import { cajaRepository } from '../src/db/repositories/caja.repository';
import { ventaRepository } from '../src/db/repositories/venta.repository';
import { empleadoRepository } from '../src/db/repositories/empleado.repository';
import { configuracionRepository } from '../src/db/repositories/configuracion.repository';
import { pedidoRepository } from '../src/db/repositories/pedido.repository';
import { codificarCursor } from '../src/db/base.repository';
import { clienteRepository } from '../src/db/repositories/cliente.repository';

describe('App End-to-End Integration Tests', () => {
  const tokenAdmin = emitirSesionEmpleado({ idEmp: 1 });
  const tokenCajero = emitirSesionEmpleado({ idEmp: 2 });
  const tokenCliente = emitirSesionCliente({ idCliente: 10 });

  beforeEach(() => {
    jest.spyOn(authRepository, 'findEmpleadoById').mockImplementation(((idEmp: any) => {
      if (Number(idEmp) === 1) {
        return Promise.resolve({
          idEmp: 1,
          idCargo: 1,
          estadoEmp: true,
          cargoNombre: 'ADMINISTRADOR',
          cargo: 'ADMINISTRADOR',
          idSuc: 1,
          nombreSuc: 'Central',
        });
      }
      return Promise.resolve({
        idEmp: 2,
        idCargo: 2,
        estadoEmp: true,
        cargoNombre: 'CAJERO',
        cargo: 'CAJERO',
        idSuc: 1,
        nombreSuc: 'Central',
      });
    }) as any);

    jest.spyOn(authRepository, 'findClienteById').mockResolvedValue({
      idCliente: 10,
      estadoCliente: true,
    } as any);

    jest.spyOn(pedidoRepository, 'listPedidosExpirados').mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Rutas Públicas', () => {
    it('GET /public/tienda debe responder 200 con lista de tiendas', async () => {
      jest.spyOn(sucursalRepository, 'getPublic').mockResolvedValue([
        {
          idSuc: 1,
          nombreSuc: 'Sucursal Matriz',
          descripcionSuc: 'Tienda principal',
          logoSuc: 'https://s3/logo.png',
        } as any,
      ]);

      const res = await request(app).get('/public/tienda');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body[0].nombre).toBe('Sucursal Matriz');
    });

    it('GET /public/productos debe responder 200 con catálogo público activo', async () => {
      jest.spyOn(productoRepository, 'listProductos').mockResolvedValue([
        {
          idPro: 1,
          nombrePro: 'Jugo de Naranja',
          precioVentaPro: 18 as any,
          existenciaPro: 10,
          tamanoPro: '500ml',
          presentacionPro: 'Botella',
          tipoPro: 'Bebida',
          imagenPro: null,
          nombreMarca: 'Del Valle',
          nombreCat: 'Bebidas',
        } as any,
      ]);

      const res = await request(app).get('/public/productos');
      expect(res.status).toBe(200);
      expect(res.body[0].nombre).toBe('Jugo de Naranja');
      expect(res.body[0].marca?.nombre || res.body[0].marca).toBe('Del Valle');
    });

    it('GET /public/productos paginado devuelve items, cursor y filtros de catálogo', async () => {
      jest.spyOn(productoRepository, 'listProductosPage').mockResolvedValue({
        items: [
          {
            idPro: 1,
            idSuc: 1,
            nombrePro: 'Jugo de Naranja',
            precioVentaPro: 18,
            costoPro: 10,
            existenciaPro: 10,
            stockMinimoPro: 2,
            idMarca: 1,
            idCat: 1,
            activoPro: true,
          } as any,
        ],
        nextCursor: 'cursor-siguiente',
        hasMore: true,
      });
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([{ idMarca: 1, nombreMarca: 'Del Valle' } as any]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([{ idCat: 1, nombreCat: 'Bebidas' } as any]);

      const res = await request(app).get('/public/productos?limit=1&idCat=1');

      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].nombre).toBe('Jugo de Naranja');
      expect(res.body.items[0].marca?.nombre).toBe('Del Valle');
      expect(res.body.items[0].categoria?.nombre).toBe('Bebidas');
      expect(res.body.hasMore).toBe(true);
      expect(res.body.nextCursor).toBe('cursor-siguiente');
      expect(res.body.categorias[0].nombre).toBe('Bebidas');
    });

    it('GET /public/productos paginado con cursor omite categorías y conserva enriquecimiento', async () => {
      const cursor = codificarCursor({ PK: 'SUC#1', SK: 'PROD#1' });
      jest.spyOn(productoRepository, 'listProductosPage').mockResolvedValue({
        items: [
          {
            idPro: 2,
            idSuc: 1,
            nombrePro: 'Agua Natural',
            precioVentaPro: 12,
            costoPro: 5,
            existenciaPro: 5,
            stockMinimoPro: 1,
            idMarca: 1,
            idCat: 2,
            activoPro: true,
          } as any,
        ],
        nextCursor: null,
        hasMore: false,
      });
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([{ idMarca: 1, nombreMarca: 'Bonafont' } as any]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([{ idCat: 2, nombreCat: 'Bebidas' } as any]);

      const res = await request(app).get(`/public/productos?limit=4&cursor=${cursor}`);

      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].marca?.nombre).toBe('Bonafont');
      expect(res.body.items[0].categoria?.nombre).toBe('Bebidas');
      expect(res.body.categorias).toEqual([]);
    });

    it('GET /public/productos paginado valida límite, filtros y cursor', async () => {
      expect((await request(app).get('/public/productos?limit=0')).status).toBe(400);
      expect((await request(app).get('/public/productos?limit=51')).status).toBe(400);
      expect((await request(app).get('/public/productos?idCat=no-es-id')).status).toBe(400);
      expect((await request(app).get('/public/productos?limit=16&cursor=no-es-un-cursor')).status).toBe(400);
    });
  });

  describe('Rutas de Clientes (admin)', () => {
    const clienteEntity = {
      idCliente: 10,
      nombreCliente: 'Martha',
      apellidoPatCliente: 'González',
      apellidoMatCliente: 'Ruiz',
      correoCliente: 'martha@ejemplo.com',
      telefono: '7771234567',
      direccion: 'Av. Reforma 123',
      notas: 'Vecina',
      saldoDeudor: 820,
      limiteCredito: 1500,
      estadoCliente: true,
      fechaRegistro: '2026-01-10T10:00:00.000Z',
    };

    it('GET /clientes lista y filtra clientes para admin', async () => {
      const spy = jest.spyOn(clienteRepository, 'listarClientes').mockResolvedValue([clienteEntity as any]);

      const res = await request(app)
        .get('/clientes?q=martha&estado=activos&deuda=con-deuda')
        .set('Authorization', `Bearer ${tokenAdmin}`);

      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalled();
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({
        nombreCompleto: 'Martha González Ruiz',
        correo: 'martha@ejemplo.com',
        telefono: '7771234567',
        saldoDeudor: 820,
        limiteCredito: 1500,
        estado: true,
      });
      expect(res.body[0].id).toBeDefined();
      expect(res.body[0].idCliente).toBeUndefined();
    });

    it('GET /clientes valida filtros y permisos', async () => {
      expect(
        (await request(app).get('/clientes?estado=invalido').set('Authorization', `Bearer ${tokenAdmin}`)).status,
      ).toBe(400);
      expect((await request(app).get('/clientes')).status).toBe(401);
      expect((await request(app).get('/clientes').set('Authorization', `Bearer ${tokenCajero}`)).status).toBe(403);
    });

    it('POST /clientes crea un cliente con datos normalizados', async () => {
      const spy = jest.spyOn(clienteRepository, 'crearCliente').mockResolvedValue({
        ...clienteEntity,
        idCliente: 25,
      } as any);

      const res = await request(app).post('/clientes').set('Authorization', `Bearer ${tokenAdmin}`).send({
        nombreCliente: 'Martha',
        apellidoPatCliente: 'González',
        telefono: '777 123 4567',
        correoCliente: 'MARTHA@Ejemplo.com',
        limiteCredito: 1500,
        deudaInicial: 100,
        direccion: 'Av. Reforma 123',
      });

      expect(res.status).toBe(201);
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          nombreCliente: 'Martha',
          telefono: '7771234567',
          correoCliente: 'martha@ejemplo.com',
          deudaInicial: 100,
          limiteCredito: 1500,
          idEmp: 1,
          idSuc: 1,
        }),
      );
      expect(res.body.id).toBeDefined();
    });

    it('POST /clientes rechaza payload inválido', async () => {
      const res = await request(app)
        .post('/clientes')
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ nombreCliente: 'A', telefono: '123', correoCliente: 'no-es-correo' });

      expect(res.status).toBe(400);
      expect(res.body.message).toBeDefined();
    });

    it('PUT /clientes/:id actualiza y PATCH /clientes/:id/estado cambia el estado', async () => {
      const actualizarSpy = jest
        .spyOn(clienteRepository, 'actualizarCliente')
        .mockResolvedValue({ ...clienteEntity, nombreCliente: 'Martha Elena', limiteCredito: 2000 } as any);
      const estadoSpy = jest
        .spyOn(clienteRepository, 'cambiarEstadoCliente')
        .mockResolvedValue({ ...clienteEntity, estadoCliente: false } as any);

      const updateRes = await request(app)
        .put('/clientes/10')
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ nombreCliente: 'Martha Elena', telefono: '7771234567', limiteCredito: 2000 });
      expect(updateRes.status).toBe(200);
      expect(actualizarSpy).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ nombreCliente: 'Martha Elena', telefono: '7771234567', limiteCredito: 2000 }),
      );
      expect(updateRes.body.nombre).toBe('Martha Elena');

      const estadoRes = await request(app)
        .patch('/clientes/10/estado')
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ estado: false });
      expect(estadoRes.status).toBe(200);
      expect(estadoSpy).toHaveBeenCalledWith(10, false);
      expect(estadoRes.body.estado).toBe(false);

      const estadoInvalido = await request(app)
        .patch('/clientes/10/estado')
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ estado: 'no' });
      expect(estadoInvalido.status).toBe(400);
    });
  });

  describe('Rutas de Rutas y Middleware', () => {
    it('Catalogos, Productos POS, Caja, Ventas y Empleados routers', async () => {
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([]);
      const rMarcas = await request(app).get('/marca').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rMarcas.status).toBe(200);

      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([]);
      const rCat = await request(app).get('/categoria').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rCat.status).toBe(200);

      jest.spyOn(sucursalRepository, 'getById').mockResolvedValue(null);
      const rSuc = await request(app).get('/sucursal').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rSuc.status).toBe(200);

      jest.spyOn(catalogoRepository, 'listCargos').mockResolvedValue([]);
      const rCargos = await request(app).get('/cargos').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rCargos.status).toBe(200);

      jest.spyOn(productoRepository, 'listProductos').mockResolvedValue([]);
      const rPos = await request(app).get('/pos/productos').set('Authorization', `Bearer ${tokenCajero}`);
      expect(rPos.status).toBe(200);

      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(null);
      const rCaja = await request(app).get('/caja/actual').set('Authorization', `Bearer ${tokenCajero}`);
      expect(rCaja.status).toBe(200);

      jest.spyOn(ventaRepository, 'listVentas').mockResolvedValue([]);
      const rVentas = await request(app).get('/ventas').set('Authorization', `Bearer ${tokenCajero}`);
      expect(rVentas.status).toBe(200);

      jest.spyOn(empleadoRepository, 'listEmpleados').mockResolvedValue([]);
      const rEmp = await request(app).get('/empleados').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rEmp.status).toBe(200);
    });

    it('Configuracion y Pedidos routers', async () => {
      jest.spyOn(configuracionRepository, 'getConfiguracion').mockResolvedValue(null);
      const rConfAdmin = await request(app)
        .get('/configuracion/transferencia')
        .set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rConfAdmin.status).toBe(200);

      jest.spyOn(configuracionRepository, 'getConfiguracion').mockResolvedValue({
        idConfiguracion: 1,
        idSuc: 1,
        banco: 'BBVA',
        titular: 'Tienda',
        clabe: '012180001234567890',
        activo: true,
      } as any);
      const rConfCli = await request(app)
        .get('/cliente/configuracion-transferencia')
        .set('Authorization', `Bearer ${tokenCliente}`);
      expect(rConfCli.status).toBe(200);

      jest.spyOn(pedidoRepository, 'listPedidosCliente').mockResolvedValue([]);
      const rPedCli = await request(app).get('/cliente/pedidos').set('Authorization', `Bearer ${tokenCliente}`);
      expect(rPedCli.status).toBe(200);

      jest.spyOn(pedidosService, 'obtenerPedidoSeguro').mockResolvedValue({ idPedido: 1 } as any);
      const rPedCliId = await request(app).get('/cliente/pedidos/1').set('Authorization', `Bearer ${tokenCliente}`);
      expect(rPedCliId.status).toBe(200);

      jest
        .spyOn(pedidosService, 'cancelarPedidoCliente')
        .mockResolvedValue({ idPedido: 1, estado: 'CANCELADO' } as any);
      const rPedCliCanc = await request(app)
        .post('/cliente/pedidos/1/cancelar')
        .set('Authorization', `Bearer ${tokenCliente}`);
      expect(rPedCliCanc.status).toBe(200);

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValue([]);
      const rPedAdmin = await request(app).get('/admin/pedidos').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rPedAdmin.status).toBe(200);

      jest.spyOn(pedidosService, 'obtenerPedidoAdmin').mockResolvedValue({ idPedido: 1 } as any);
      const rPedAdminId = await request(app).get('/admin/pedidos/1').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rPedAdminId.status).toBe(200);

      jest.spyOn(pedidosService, 'aprobarPedidoAdmin').mockResolvedValue({ idPedido: 1, estado: 'PAGADO' } as any);
      const rPedApprove = await request(app)
        .post('/admin/pedidos/1/aprobar')
        .set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rPedApprove.status).toBe(200);

      jest.spyOn(pedidosService, 'rechazarPedidoAdmin').mockResolvedValue({ idPedido: 1, estado: 'RECHAZADO' } as any);
      const rPedReject = await request(app)
        .post('/admin/pedidos/1/rechazar')
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ motivo: 'Invalido' });
      expect(rPedReject.status).toBe(200);

      jest.spyOn(pedidosService, 'cambiarEstadoOperativo').mockResolvedValue({ idPedido: 1, estado: 'LISTO' } as any);
      const rPedListo = await request(app).post('/admin/pedidos/1/listo').set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rPedListo.status).toBe(200);

      jest
        .spyOn(pedidosService, 'cambiarEstadoOperativo')
        .mockResolvedValue({ idPedido: 1, estado: 'ENTREGADO' } as any);
      const rPedEntr = await request(app)
        .post('/admin/pedidos/1/entregar')
        .set('Authorization', `Bearer ${tokenAdmin}`);
      expect(rPedEntr.status).toBe(200);
    });
  });

  describe('API same-origin prefijo /api y hardening HTTP', () => {
    it('responde /api/health igual que /health y agrega X-Request-Id', async () => {
      const directa = await request(app).get('/health');
      expect(directa.status).toBe(200);
      expect(directa.body.status).toBe('ok');
      expect(typeof directa.body.version).toBe('string');
      expect(directa.body.version.length).toBeGreaterThan(0);
      expect(directa.body.version).not.toBe('640ef88-v2');

      const conPrefijo = await request(app).get('/api/health').set('X-Request-Id', 'req-12345678');
      expect(conPrefijo.status).toBe(200);
      expect(conPrefijo.body.status).toBe('ok');
      expect(conPrefijo.body.version).toBe(directa.body.version);
      expect(conPrefijo.headers['x-request-id']).toBe('req-12345678');

      const invalido = await request(app).get('/api/health').set('X-Request-Id', 'corto');
      expect(invalido.status).toBe(200);
      expect(invalido.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('CORS acepta el origen exacto configurado y rechaza wildcard CloudFront', async () => {
      const permitido = await request(app).get('/health').set('Origin', 'https://test.example.com');
      expect(permitido.headers['access-control-allow-origin']).toBe('https://test.example.com');

      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const rechazado = await request(app).get('/health').set('Origin', 'https://evil.cloudfront.net');
      expect(rechazado.status).toBe(500);
      expect(rechazado.headers['access-control-allow-origin']).toBeUndefined();
      error.mockRestore();
    });

    it('rechaza cuerpos JSON mayores a 256kb con 413', async () => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const res = await request(app)
        .post('/api/auth/login')
        .send({ usuario: 'demo', contrasena: 'x'.repeat(300 * 1024) });
      expect(res.status).toBe(413);
      error.mockRestore();
    });
  });

  describe('Control de Acceso y Errores 404', () => {
    it('GET /productos debe rechazar sin token con 401', async () => {
      const res = await request(app).get('/productos');
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Sesión no válida');
    });

    it('GET /ruta-inexistente debe responder 404 con notFoundHandler', async () => {
      const res = await request(app).get('/api/ruta-que-no-existe');
      expect(res.status).toBe(404);
      expect(res.body.message).toContain('Ruta no encontrada');
    });
  });
});
