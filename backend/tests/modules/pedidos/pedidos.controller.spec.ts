import { Request, Response } from 'express';
import { pedidosController } from '../../../src/modules/pedidos/pedidos.controller';
import * as pedidosModule from '../../../src/modules/pedidos/pedidos.service';

describe('PedidosController Comprehensive Suite', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = {
      params: {},
      body: {},
      query: {},
      cliente: { idCliente: 1 } as any,
      empleado: { idEmp: 1, idSuc: 1, cargo: 'ADMINISTRADOR' } as any,
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      setHeader: jest.fn().mockReturnThis(),
      sendFile: jest.fn().mockReturnThis(),
      redirect: jest.fn().mockReturnThis(),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Cliente Endpoints', () => {
    it('crearPedido y listarPedidosCliente', async () => {
      mockReq.cliente = undefined;
      await pedidosController.crearPedido(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.cliente = { idCliente: 1 } as any;
      jest.spyOn(pedidosModule.pedidosService, 'crearPedidoCliente').mockResolvedValue({ idPedido: 10 } as any);
      await pedidosController.crearPedido(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(201);

      mockReq.cliente = undefined;
      await pedidosController.listarPedidosCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.cliente = { idCliente: 1 } as any;
      jest.spyOn(pedidosModule.pedidosService, 'liberarPedidosExpirados').mockResolvedValue(undefined as any);
      jest.spyOn(pedidosModule.pedidosService, 'listarPedidosCliente').mockResolvedValue([{ idPedido: 10 }] as any);
      await pedidosController.listarPedidosCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();
    });

    it('obtenerPedidoCliente y cancelarPedidoCliente', async () => {
      mockReq.params = { id: 'invalido' };
      await pedidosController.obtenerPedidoCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.cliente = undefined;
      await pedidosController.obtenerPedidoCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.cliente = { idCliente: 1 } as any;
      jest.spyOn(pedidosModule.pedidosService, 'liberarPedidosExpirados').mockResolvedValue(undefined as any);
      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoSeguro').mockResolvedValueOnce(null);
      await pedidosController.obtenerPedidoCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(404);

      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoSeguro').mockResolvedValueOnce({ idPedido: 1 } as any);
      await pedidosController.obtenerPedidoCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalledWith({ idPedido: 1 });

      // Cancelar
      mockReq.params = { id: 'invalido' };
      await pedidosController.cancelarPedidoCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.cliente = undefined;
      await pedidosController.cancelarPedidoCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.cliente = { idCliente: 1 } as any;
      jest
        .spyOn(pedidosModule.pedidosService, 'cancelarPedidoCliente')
        .mockResolvedValue({ idPedido: 1, estado: 'CANCELADO' } as any);
      await pedidosController.cancelarPedidoCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalledWith({ idPedido: 1, estado: 'CANCELADO' });
    });

    it('presignComprobante y confirmarComprobante', async () => {
      mockReq.params = { id: 'invalido' };
      await pedidosController.presignComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.cliente = undefined;
      await pedidosController.presignComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.cliente = { idCliente: 1 } as any;
      mockReq.body = { mimeType: 'audio/mp3' };
      await pedidosController.presignComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.body = { mimeType: 'image/png', filename: 'comprobante.png' };
      await pedidosController.presignComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.body = { mimeType: 'image/png', filename: 'comprobante.png', size: 2048 };
      const presignSpy = jest
        .spyOn(pedidosModule.pedidosService, 'presignComprobante')
        .mockResolvedValue({ uploadUrl: 'http://url', key: 'comprobantes/1/1/comprobante.png' } as any);
      await pedidosController.presignComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({ uploadUrl: 'http://url', idPedido: 1 }));
      expect(presignSpy).toHaveBeenCalledWith(1, 1, 'image/png', 2048, 'comprobante.png');

      // Confirmar
      mockReq.params = { id: 'invalido' };
      await pedidosController.confirmarComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.cliente = undefined;
      await pedidosController.confirmarComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.cliente = { idCliente: 1 } as any;
      mockReq.body = {};
      await pedidosController.confirmarComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.body = { key: 'comprobantes/1/1/foto.jpg', nombreOriginal: 'foto.jpg' };
      const confirmSpy = jest
        .spyOn(pedidosModule.pedidosService, 'confirmarComprobante')
        .mockResolvedValue({ idPedido: 1 } as any);
      await pedidosController.confirmarComprobante(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalledWith({ idPedido: 1 });
      expect(confirmSpy).toHaveBeenCalledWith(1, 1, 'comprobantes/1/1/foto.jpg', 'foto.jpg');
    });

    it('verComprobanteCliente (solo URL prefirmada, sin fallback local)', async () => {
      mockReq.params = { id: 'invalido' };
      await pedidosController.verComprobanteCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.cliente = undefined;
      await pedidosController.verComprobanteCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.cliente = { idCliente: 1 } as any;
      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoSeguro').mockResolvedValueOnce(null as any);
      await pedidosController.verComprobanteCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(404);

      // S3 con json y con redirect
      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoSeguro').mockResolvedValue({
        tieneComprobante: true,
        comprobanteUrl: 'https://bucket.s3.amazonaws.com/key.jpg',
        comprobante: {
          url: 'https://bucket.s3.amazonaws.com/key.jpg',
          mime: 'image/jpeg',
          nombre: 'comprobante.jpg',
        },
      } as any);
      mockReq.query = { json: 'true' };
      await pedidosController.verComprobanteCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();

      mockReq.query = {};
      await pedidosController.verComprobanteCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.redirect).toHaveBeenCalled();

      // Sin comprobanteUrl (registros legacy locales) responde 404, nunca sendFile
      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoSeguro').mockResolvedValue({
        tieneComprobante: false,
        comprobanteUrl: null,
        comprobante: null,
      } as any);
      mockReq.query = {};
      await pedidosController.verComprobanteCliente(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(404);
      expect(mockRes.sendFile).not.toHaveBeenCalled();
    });
  });

  describe('Admin Endpoints', () => {
    it('listarPedidosAdmin y obtenerPedidoAdmin', async () => {
      mockReq.empleado = { idEmp: 1, idSuc: null } as any;
      await pedidosController.listarPedidosAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(409);

      mockReq.empleado = { idEmp: 1, idSuc: 1 } as any;
      jest.spyOn(pedidosModule.pedidosService, 'liberarPedidosExpirados').mockResolvedValue(undefined as any);
      jest.spyOn(pedidosModule.pedidosService, 'listarPedidosAdmin').mockResolvedValue([]);
      await pedidosController.listarPedidosAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();

      // Obtener
      mockReq.params = { id: 'invalido' };
      await pedidosController.obtenerPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.empleado = { idEmp: 1, idSuc: null } as any;
      await pedidosController.obtenerPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(409);

      mockReq.empleado = { idEmp: 1, idSuc: 1 } as any;
      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoAdmin').mockResolvedValueOnce(null);
      await pedidosController.obtenerPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(404);

      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoAdmin').mockResolvedValueOnce({ idPedido: 1 } as any);
      await pedidosController.obtenerPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalledWith({ idPedido: 1 });
    });

    it('verComprobanteAdmin (solo URL prefirmada, sin fallback local)', async () => {
      mockReq.params = { id: 'invalido' };
      await pedidosController.verComprobanteAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.empleado = { idEmp: 1, idSuc: null } as any;
      await pedidosController.verComprobanteAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(409);

      mockReq.empleado = { idEmp: 1, idSuc: 1 } as any;
      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoAdmin').mockResolvedValueOnce(null);
      await pedidosController.verComprobanteAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(404);

      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoAdmin').mockResolvedValue({
        tieneComprobante: true,
        comprobanteUrl: 'https://bucket.s3.amazonaws.com/key.jpg',
        comprobante: {
          url: 'https://bucket.s3.amazonaws.com/key.jpg',
          mime: 'image/jpeg',
          nombre: 'comprobante.jpg',
        },
      } as any);
      mockReq.query = { json: 'true' };
      await pedidosController.verComprobanteAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();

      mockReq.query = {};
      await pedidosController.verComprobanteAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.redirect).toHaveBeenCalled();

      // Sin URL prefirmada (legacy local) => 404, nunca sendFile
      jest.spyOn(pedidosModule.pedidosService, 'obtenerPedidoAdmin').mockResolvedValue({
        tieneComprobante: false,
        comprobanteUrl: null,
        comprobante: null,
      } as any);
      await pedidosController.verComprobanteAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(404);
      expect(mockRes.sendFile).not.toHaveBeenCalled();
    });

    it('rechazarPedidoAdmin, aprobarPedidoAdmin y cambios de estado', async () => {
      mockReq.params = { id: 'invalido' };
      await pedidosController.rechazarPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.empleado = { idEmp: 1, idSuc: null } as any;
      await pedidosController.rechazarPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.empleado = { idEmp: 1, idSuc: 1 } as any;
      jest
        .spyOn(pedidosModule.pedidosService, 'rechazarPedidoAdmin')
        .mockResolvedValue({ idPedido: 1, estado: 'RECHAZADO' } as any);
      await pedidosController.rechazarPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();

      // Aprobar
      mockReq.params = { id: 'invalido' };
      await pedidosController.aprobarPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.empleado = { idEmp: 1, idSuc: null } as any;
      await pedidosController.aprobarPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(401);

      mockReq.empleado = { idEmp: 1, idSuc: 1 } as any;
      jest
        .spyOn(pedidosModule.pedidosService, 'aprobarPedidoAdmin')
        .mockResolvedValue({ idPedido: 1, estado: 'PAGADO' } as any);
      await pedidosController.aprobarPedidoAdmin(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();

      // Cambiar estado listo / entregar
      mockReq.params = { id: 'invalido' };
      await pedidosController.cambiarEstadoListo(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.empleado = { idEmp: 1, idSuc: null } as any;
      await pedidosController.cambiarEstadoListo(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(409);

      mockReq.empleado = { idEmp: 1, idSuc: 1 } as any;
      jest
        .spyOn(pedidosModule.pedidosService, 'cambiarEstadoOperativo')
        .mockResolvedValue({ idPedido: 1, estado: 'LISTO' } as any);
      await pedidosController.cambiarEstadoListo(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();

      mockReq.params = { id: 'invalido' };
      await pedidosController.cambiarEstadoEntregar(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(400);

      mockReq.params = { id: '1' };
      mockReq.empleado = { idEmp: 1, idSuc: null } as any;
      await pedidosController.cambiarEstadoEntregar(mockReq as Request, mockRes as Response);
      expect(mockRes.status).toHaveBeenCalledWith(409);

      mockReq.empleado = { idEmp: 1, idSuc: 1 } as any;
      jest
        .spyOn(pedidosModule.pedidosService, 'cambiarEstadoOperativo')
        .mockResolvedValue({ idPedido: 1, estado: 'ENTREGADO' } as any);
      await pedidosController.cambiarEstadoEntregar(mockReq as Request, mockRes as Response);
      expect(mockRes.json).toHaveBeenCalled();
    });
  });
});
