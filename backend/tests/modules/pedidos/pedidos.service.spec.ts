import {
  pedidosService,
  normalizarConfiguracionTransferencia,
  normalizarPedidoAdmin,
  normalizarPedido,
  configuracionTransferenciaPedido,
} from '../../../src/modules/pedidos/pedidos.service';
import { pedidoRepository } from '../../../src/db/repositories/pedido.repository';
import { productoRepository } from '../../../src/db/repositories/producto.repository';
import { configuracionRepository } from '../../../src/db/repositories/configuracion.repository';
import { authRepository } from '../../../src/db/repositories/auth.repository';
import { storageService } from '../../../src/services/storage.service';
import type { PedidoClienteEntity } from '../../../src/modules/pedidos/pedido.types';

const UUID = '11111111-1111-4111-8111-111111111111';

function pedidoBase(overrides: Partial<PedidoClienteEntity> = {}): PedidoClienteEntity {
  return {
    idPedido: 1,
    idCliente: 1,
    idSuc: 1,
    clienteNombre: 'Test User',
    clienteCorreo: 'test@user.com',
    totalPedido: 20,
    estado: 'PENDIENTE_PAGO',
    metodoPago: 'TRANSFERENCIA',
    fechaCreacion: '2026-09-19T10:00:00.000Z',
    fechaLimitePago: '2099-09-20T10:00:00.000Z',
    detalles: [
      {
        idPro: 1,
        nombrePro: 'Sabritas Sal',
        cantidad: 1,
        precioUnitario: 20,
        subtotal: 20,
      },
    ],
    ...overrides,
  };
}

const productoBase = {
  idPro: 1,
  idSuc: 1,
  nombrePro: 'Sabritas Sal',
  precioVentaPro: 20,
  costoPro: 10,
  existenciaPro: 100,
  stockMinimoPro: 1,
  activoPro: true,
};

describe('PedidosService (casos de uso)', () => {
  beforeEach(() => {
    jest.spyOn(pedidoRepository, 'listPedidosExpirados').mockResolvedValue([]);
    jest.spyOn(pedidoRepository, 'getPedidoByUuid').mockResolvedValue(null);
    jest.spyOn(authRepository, 'findClienteById').mockResolvedValue({
      idCliente: 1,
      nombreCliente: 'Test',
      apellidoPatCliente: 'User',
      correoCliente: 'test@user.com',
      estadoCliente: true,
    });
    jest.spyOn(authRepository, 'findEmpleadoById').mockResolvedValue({
      idEmp: 1,
      idSuc: 1,
      idCargo: 1,
      nombreEmp: 'Admin',
      apellidoPatEmp: 'Tienda',
      correoEmp: 'admin@tienda.com',
      contrasenaHash: 'hash',
      estadoEmp: true,
    });
    jest.spyOn(configuracionRepository, 'getConfiguracion').mockResolvedValue({
      idConfiguracion: 1,
      idSuc: 1,
      banco: 'BBVA',
      titular: 'Tienda',
      clabe: '012180001234567890',
      activo: true,
      fechaActualizacion: '2026-01-01T00:00:00.000Z',
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Funciones puras y helpers', () => {
    it('normalizarConfiguracionTransferencia', () => {
      expect(normalizarConfiguracionTransferencia(null)).toBeNull();
      const conf = { idConfiguracion: 1, idSuc: 1, banco: 'BBVA', titular: 'Tienda', activo: true };
      expect(normalizarConfiguracionTransferencia(conf, false)?.banco).toBe('BBVA');
      const admin = normalizarConfiguracionTransferencia(conf, true);
      expect(admin?.banco).toBe('BBVA');
      expect(admin?.activo).toBe(true);
    });

    it('normalizarPedidoAdmin, normalizarPedido y configuracionTransferenciaPedido', () => {
      const pedido = {
        idPedido: 1,
        idCliente: 1,
        estado: 'PENDIENTE_PAGO',
        totalPedido: 100,
        bancoSnapshot: 'BBVA',
        detalles: [],
      };
      expect(normalizarPedidoAdmin(pedido).id).toBeDefined();
      expect(normalizarPedido(pedido).id).toBeDefined();
      expect(configuracionTransferenciaPedido(pedido)?.banco).toBe('BBVA');
      expect(configuracionTransferenciaPedido({})).toBeNull();
    });
  });

  describe('Configuración y limpieza de expirados', () => {
    it('obtenerConfiguracionTransferencia valida configuración activa', async () => {
      jest.spyOn(configuracionRepository, 'getConfiguracion').mockResolvedValueOnce(null);
      await expect(pedidosService.obtenerConfiguracionTransferencia(1)).rejects.toMatchObject({ status: 409 });

      const conf = await pedidosService.obtenerConfiguracionTransferencia(1);
      expect(conf.banco).toBe('BBVA');
      expect(await pedidosService.obtenerSucursalDisponibleCliente()).toBe(1);
    });

    it('liberarPedidosExpirados consulta candidatos acotados y expira de forma idempotente', async () => {
      const candidato = pedidoBase({ fechaLimitePago: '2020-01-01T00:00:00.000Z' });
      const candidatosSpy = jest.spyOn(pedidoRepository, 'listPedidosExpirados').mockResolvedValue([candidato]);
      const expirarSpy = jest
        .spyOn(pedidoRepository, 'expirarPedido')
        .mockResolvedValue({ ...candidato, estado: 'EXPIRADO' });

      const res = await pedidosService.liberarPedidosExpirados(1, 1);
      expect(candidatosSpy).toHaveBeenCalledWith(1, expect.any(String), 25);
      expect(expirarSpy).toHaveBeenCalledWith(1, 1);
      expect(res).toMatchObject({ candidatos: 1, expirados: 1, errores: 0 });

      // Dos ejecuciones concurrentes: el repositorio confirma atómicamente y no duplica efectos
      await Promise.all([pedidosService.liberarPedidosExpirados(1, 1), pedidosService.liberarPedidosExpirados(1, 1)]);
      expect(expirarSpy).toHaveBeenCalledTimes(3);
    });

    it('liberarPedidosExpirados tolera errores de repositorio sin romper el flujo', async () => {
      jest.spyOn(pedidoRepository, 'listPedidosExpirados').mockRejectedValueOnce(new Error('Dynamo caído'));
      const errores = jest.spyOn(console, 'error').mockImplementation(() => {});
      const res = await pedidosService.liberarPedidosExpirados(undefined, 1);
      expect(res).toMatchObject({ candidatos: 0, expirados: 0, errores: 1 });
      errores.mockRestore();
    });
  });

  describe('crearPedidoCliente', () => {
    it('valida uuid, items y cantidades', async () => {
      await expect(pedidosService.crearPedidoCliente(1, { uuidPedido: 'invalido' })).rejects.toMatchObject({
        status: 400,
      });
      await expect(pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [] })).rejects.toMatchObject({
        status: 400,
      });
      await expect(
        pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [{ idPro: 'invalido', cantidad: 1 }] }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [{ idPro: 1, cantidad: -5 }] }),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('rechaza configuración inactiva, producto no encontrado, inactivo, precio inválido y sin stock', async () => {
      jest.spyOn(configuracionRepository, 'getConfiguracion').mockResolvedValueOnce(null);
      await expect(
        pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [{ idPro: 1, cantidad: 1 }] }),
      ).rejects.toMatchObject({ status: 409 });

      const batchSpy = jest.spyOn(productoRepository, 'getProductosByIds');
      batchSpy.mockResolvedValueOnce([]);
      await expect(
        pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [{ idPro: 1, cantidad: 1 }] }),
      ).rejects.toMatchObject({ status: 404 });

      batchSpy.mockResolvedValueOnce([{ ...productoBase, activoPro: false } as any]);
      await expect(
        pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [{ idPro: 1, cantidad: 1 }] }),
      ).rejects.toMatchObject({ status: 409 });

      batchSpy.mockResolvedValueOnce([{ ...productoBase, precioVentaPro: -1 } as any]);
      await expect(
        pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [{ idPro: 1, cantidad: 1 }] }),
      ).rejects.toMatchObject({ status: 409 });

      batchSpy.mockResolvedValueOnce([{ ...productoBase, existenciaPro: 1 } as any]);
      await expect(
        pedidosService.crearPedidoCliente(1, { uuidPedido: UUID, items: [{ idPro: 1, cantidad: 10 }] }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('retorna pedido existente por idempotencia sin crear otro', async () => {
      jest.spyOn(pedidoRepository, 'getPedidoByUuid').mockResolvedValueOnce(pedidoBase());
      const crearSpy = jest.spyOn(pedidoRepository, 'createPedido');

      const res = await pedidosService.crearPedidoCliente(1, {
        uuidPedido: UUID,
        items: [{ idPro: 1, cantidad: 1 }],
      });
      expect(res.id).toBeDefined();
      expect(crearSpy).not.toHaveBeenCalled();
    });

    it('crea el pedido con total en centavos y productos por BatchGet', async () => {
      jest.spyOn(pedidoRepository, 'getPedidoByUuid').mockResolvedValue(null);
      const batchSpy = jest.spyOn(productoRepository, 'getProductosByIds').mockResolvedValue([productoBase as any]);
      const crearSpy = jest
        .spyOn(pedidoRepository, 'createPedido')
        .mockImplementation(async (data) =>
          pedidoBase({ idPedido: 100, totalPedido: data.totalPedido, uuidPedido: data.uuidPedido }),
        );

      const res = await pedidosService.crearPedidoCliente(1, {
        uuidPedido: UUID,
        items: [{ idPro: 1, cantidad: 2 }],
      });

      expect(batchSpy).toHaveBeenCalledWith([1], 1);
      expect(crearSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          idCliente: 1,
          idSuc: 1,
          uuidPedido: UUID,
          totalPedido: 40,
        }),
      );
      expect(res.folio).toBe('PED-000100');
      expect(res.total).toBe(40);
    });
  });

  describe('Lecturas y comprobantes', () => {
    it('obtenerPedidoSeguro genera URL prefirmada y configuración', async () => {
      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValue({
        ...pedidoBase({ estado: 'PAGADO' }),
        comprobanteRuta: 'comprobantes/1/1/foto.jpg',
        comprobanteMime: 'image/jpeg',
        comprobanteNombre: 'foto.jpg',
      });
      const downloadSpy = jest
        .spyOn(storageService, 'generarPresignedDownload')
        .mockResolvedValue('https://firmada.example/foto.jpg');

      const res = await pedidosService.obtenerPedidoSeguro(1, 1);
      expect(downloadSpy).toHaveBeenCalledWith('comprobantes/1/1/foto.jpg', 'foto.jpg', 'image/jpeg');
      expect(res?.comprobanteUrl).toBe('https://firmada.example/foto.jpg');
      expect(res?.configuracionTransferencia?.banco).toBe('BBVA');
      expect(res?.items).toHaveLength(1);

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(null);
      expect(await pedidosService.obtenerPedidoSeguro(1, 1)).toBeNull();
    });

    it('listarPedidosCliente y listarPedidosAdmin mapean resúmenes', async () => {
      jest.spyOn(pedidoRepository, 'listPedidosCliente').mockResolvedValue([pedidoBase()]);
      const cliente = await pedidosService.listarPedidosCliente(1);
      expect(cliente[0]?.estado).toBe('PENDIENTE_PAGO');

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValue([pedidoBase()]);
      const admin = await pedidosService.listarPedidosAdmin(1);
      expect(admin[0]?.cliente.nombre).toBe('Test User');
      expect(admin[0]?.total).toBe(20);
    });

    it('presignComprobante valida existencia, estado, vencimiento y MIME', async () => {
      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(null);
      await expect(pedidosService.presignComprobante(1, 1, 'image/png', 100)).rejects.toMatchObject({ status: 404 });

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(pedidoBase({ estado: 'PAGADO' }));
      await expect(pedidosService.presignComprobante(1, 1, 'image/png', 100)).rejects.toMatchObject({ status: 409 });

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(pedidoBase());
      await expect(pedidosService.presignComprobante(1, 1, 'audio/mp3', 100)).rejects.toMatchObject({ status: 400 });

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce({
        ...pedidoBase(),
        fechaLimitePago: '2020-01-01T00:00:00.000Z',
      });
      const expirarSpy = jest.spyOn(pedidoRepository, 'expirarPedido').mockResolvedValueOnce(null);
      await expect(pedidosService.presignComprobante(1, 1, 'image/png', 100)).rejects.toMatchObject({ status: 409 });
      expect(expirarSpy).toHaveBeenCalledWith(1, 1);

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(pedidoBase());
      const storageSpy = jest.spyOn(storageService, 'generarPresignedUpload').mockResolvedValueOnce({
        uploadUrl: 'http://upload',
        key: 'comprobantes/1/1/archivo.png',
        fileName: 'archivo.png',
        expiresIn: 900,
        maxBytes: 10 * 1024 * 1024,
      });
      const pres = await pedidosService.presignComprobante(1, 1, 'image/png', 1024, 'archivo.png');
      expect(pres.key).toBe('comprobantes/1/1/archivo.png');
      expect(storageSpy).toHaveBeenCalledWith({
        folder: 'comprobantes',
        mimeType: 'image/png',
        contentLength: 1024,
        ownerSegments: [1, 1],
        nombreArchivoOriginal: 'archivo.png',
      });
    });

    it('confirmarComprobante valida pertenencia, HeadObject y reemplaza el anterior', async () => {
      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(null);
      await expect(pedidosService.confirmarComprobante(1, 1, 'comprobantes/1/1/comprobante.jpg')).rejects.toMatchObject(
        { status: 404 },
      );

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(pedidoBase({ estado: 'ENTREGADO' }));
      await expect(pedidosService.confirmarComprobante(1, 1, 'comprobantes/1/1/comprobante.jpg')).rejects.toMatchObject(
        { status: 409 },
      );

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(pedidoBase());
      const verificarSpy = jest.spyOn(storageService, 'verificarSubida');
      await expect(pedidosService.confirmarComprobante(1, 1, 'comprobantes/2/1/comprobante.jpg')).rejects.toMatchObject(
        { status: 400 },
      );
      expect(verificarSpy).not.toHaveBeenCalled();

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(
        pedidoBase({
          comprobanteRuta: 'comprobantes/1/1/anterior.jpg',
        }),
      );
      verificarSpy.mockResolvedValueOnce({
        key: 'comprobantes/1/1/nuevo.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 123,
      });
      const updateSpy = jest.spyOn(pedidoRepository, 'updateComprobante').mockResolvedValueOnce({
        ...pedidoBase({ estado: 'EN_REVISION' }),
        comprobanteRuta: 'comprobantes/1/1/nuevo.jpg',
      });
      const eliminarSpy = jest.spyOn(storageService, 'eliminarArchivo').mockResolvedValueOnce();

      const res = await pedidosService.confirmarComprobante(1, 1, 'comprobantes/1/1/nuevo.jpg', 'archivo.jpg');
      expect(res.estado).toBe('EN_REVISION');
      expect(updateSpy).toHaveBeenCalledWith(
        1,
        1,
        expect.objectContaining({
          comprobanteRuta: 'comprobantes/1/1/nuevo.jpg',
          comprobanteMime: 'image/jpeg',
          estado: 'EN_REVISION',
        }),
      );
      expect(eliminarSpy).toHaveBeenCalledWith('comprobantes/1/1/anterior.jpg');
    });
  });

  describe('Cancelaciones', () => {
    it('cancelarPedidoCliente valida estado y libera comprobante', async () => {
      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(null);
      await expect(pedidosService.cancelarPedidoCliente(1, 1)).rejects.toMatchObject({ status: 404 });

      jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValueOnce(pedidoBase({ estado: 'PAGADO' }));
      await expect(pedidosService.cancelarPedidoCliente(1, 1)).rejects.toMatchObject({ status: 409 });

      jest
        .spyOn(pedidoRepository, 'getPedidoById')
        .mockResolvedValueOnce(pedidoBase({ estado: 'EN_REVISION', comprobanteRuta: 'comprobantes/test.jpg' }));
      jest
        .spyOn(pedidoRepository, 'cancelarPedido')
        .mockResolvedValueOnce(pedidoBase({ estado: 'CANCELADO', motivoCancelacion: 'Cancelado por el cliente' }));
      const eliminarSpy = jest.spyOn(storageService, 'eliminarArchivo').mockResolvedValueOnce();

      const cancelado = await pedidosService.cancelarPedidoCliente(1, 1);
      expect(cancelado.estado).toBe('CANCELADO');
      expect(eliminarSpy).toHaveBeenCalledWith('comprobantes/test.jpg');
    });

    it('cancelarPedidoAdmin valida y cancela', async () => {
      await expect(pedidosService.cancelarPedidoAdmin(0, 1, 1)).rejects.toMatchObject({ status: 400 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([]);
      await expect(pedidosService.cancelarPedidoAdmin(99, 1, 1)).rejects.toMatchObject({ status: 404 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase({ estado: 'PAGADO' })]);
      await expect(pedidosService.cancelarPedidoAdmin(1, 1, 1)).rejects.toMatchObject({ status: 409 });

      jest
        .spyOn(pedidoRepository, 'listPedidosAdmin')
        .mockResolvedValueOnce([pedidoBase({ estado: 'EN_REVISION', comprobanteRuta: 'comprobantes/fake.jpg' })]);
      jest.spyOn(pedidoRepository, 'cancelarPedido').mockResolvedValueOnce(pedidoBase({ estado: 'CANCELADO' }));
      const eliminarSpy = jest.spyOn(storageService, 'eliminarArchivo').mockResolvedValueOnce();

      const res = await pedidosService.cancelarPedidoAdmin(1, 1, 1, 'Comprobante inválido o falso');
      expect(res?.estado).toBe('CANCELADO');
      expect(eliminarSpy).toHaveBeenCalledWith('comprobantes/fake.jpg');
    });
  });

  describe('Operaciones administrativas', () => {
    it('rechazarPedidoAdmin valida motivo y estado', async () => {
      await expect(pedidosService.rechazarPedidoAdmin(0, 1, 1, 'ab')).rejects.toMatchObject({ status: 400 });
      await expect(pedidosService.rechazarPedidoAdmin(1, 1, 1, 'ab')).rejects.toMatchObject({ status: 400 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([]);
      await expect(pedidosService.rechazarPedidoAdmin(1, 1, 1, 'Motivo')).rejects.toMatchObject({ status: 404 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase()]);
      await expect(pedidosService.rechazarPedidoAdmin(1, 1, 1, 'Motivo')).rejects.toMatchObject({ status: 409 });

      jest
        .spyOn(pedidoRepository, 'listPedidosAdmin')
        .mockResolvedValueOnce([pedidoBase({ estado: 'EN_REVISION', comprobanteRuta: 'comprobantes/foto.jpg' })]);
      jest.spyOn(pedidoRepository, 'rechazarPedido').mockResolvedValueOnce(pedidoBase({ estado: 'RECHAZADO' }));
      jest.spyOn(storageService, 'eliminarArchivo').mockResolvedValueOnce();

      const res = await pedidosService.rechazarPedidoAdmin(1, 1, 1, 'Comprobante ilegible');
      expect(res?.estado).toBe('RECHAZADO');
    });

    it('aprobarPedidoAdmin valida existencia y estado', async () => {
      await expect(pedidosService.aprobarPedidoAdmin(0, 1, 1)).rejects.toMatchObject({ status: 400 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([]);
      await expect(pedidosService.aprobarPedidoAdmin(1, 1, 1)).rejects.toMatchObject({ status: 404 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase({ estado: 'PAGADO' })]);
      await expect(pedidosService.aprobarPedidoAdmin(1, 1, 1)).rejects.toMatchObject({ status: 409 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase()]);
      await expect(pedidosService.aprobarPedidoAdmin(1, 1, 1)).rejects.toMatchObject({ status: 409 });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase({ estado: 'EN_REVISION' })]);
      jest.spyOn(pedidoRepository, 'aprobarPedido').mockResolvedValueOnce(pedidoBase({ estado: 'PAGADO' }));

      const res = await pedidosService.aprobarPedidoAdmin(1, 1, 1);
      expect(res?.estado).toBe('PAGADO');
    });

    it('cambiarEstadoOperativo valida transición LISTO/ENTREGADO', async () => {
      await expect(pedidosService.cambiarEstadoOperativo(0, 1, 'PAGADO', 'LISTO')).rejects.toMatchObject({
        status: 400,
      });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([]);
      await expect(pedidosService.cambiarEstadoOperativo(1, 1, 'PAGADO', 'LISTO')).rejects.toMatchObject({
        status: 404,
      });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase({ estado: 'PAGADO' })]);
      await expect(pedidosService.cambiarEstadoOperativo(1, 1, 'PAGADO', 'INVALIDO')).rejects.toMatchObject({
        status: 400,
      });

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase({ estado: 'PAGADO' })]);
      const updateSpy = jest
        .spyOn(pedidoRepository, 'updateEstado')
        .mockResolvedValueOnce(pedidoBase({ estado: 'LISTO' }));
      const res = await pedidosService.cambiarEstadoOperativo(1, 1, 'PAGADO', 'LISTO');
      expect(res?.estado).toBe('LISTO');
      expect(updateSpy).toHaveBeenCalledWith(1, 1, 'LISTO', 'PAGADO');

      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([pedidoBase({ estado: 'LISTO' })]);
      jest.spyOn(pedidoRepository, 'updateEstado').mockResolvedValueOnce(pedidoBase({ estado: 'ENTREGADO' }));
      const entregado = await pedidosService.cambiarEstadoOperativo(1, 1, 'LISTO', 'ENTREGADO');
      expect(entregado?.estado).toBe('ENTREGADO');
    });
  });
});
