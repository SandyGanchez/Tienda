import { Request, Response } from 'express';
import { productosController } from '../../../src/modules/productos/productos.controller';
import { productosService } from '../../../src/modules/productos/productos.service';
import { codificarCursor } from '../../../src/db/base.repository';

describe('ProductosController', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = { params: {}, body: {} };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('listarAdmin, listarPos y listarPublico', async () => {
    jest.spyOn(productosService, 'listarAdmin').mockResolvedValue([{ idPro: 1 } as any]);
    await productosController.listarAdmin(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith([{ idPro: 1 }]);

    jest.spyOn(productosService, 'listarPos').mockResolvedValue([{ idPro: 2 } as any]);
    await productosController.listarPos(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith([{ idPro: 2 }]);

    jest.spyOn(productosService, 'listarPublico').mockResolvedValue([{ idPro: 3 } as any]);
    await productosController.listarPublico(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith([{ idPro: 3 }]);
  });

  it('listarPublico paginado valida y transforma query params hacia el servicio', async () => {
    const cursor = codificarCursor({ PK: 'SUC#1', SK: 'PROD#2' });
    mockReq.query = { limit: '2', cursor, q: ' jugo ', idCat: '1', idMarca: '2' };
    const pagina = { items: [{ id: 'p1' }], nextCursor: 'cursor-2', hasMore: true, categorias: [] };
    const spy = jest.spyOn(productosService, 'listarPublicoPaginado').mockResolvedValue(pagina as any);

    await productosController.listarPublico(mockReq as Request, mockRes as Response);

    expect(spy).toHaveBeenCalledWith({ limit: 2, cursor, q: 'jugo', idCat: 1, idMarca: 2 });
    expect(mockRes.json).toHaveBeenCalledWith(pagina);
  });

  it('listarPublico paginado rechaza cursor inválido antes de consultar', async () => {
    mockReq.query = { cursor: 'cursor-invalido' };
    await expect(productosController.listarPublico(mockReq as Request, mockRes as Response)).rejects.toMatchObject({
      status: 400,
    });
  });

  it('listarPublico rechaza límites e identificadores inválidos', async () => {
    mockReq.query = { limit: '0' };
    await expect(productosController.listarPublico(mockReq as Request, mockRes as Response)).rejects.toMatchObject({
      status: 400,
    });

    mockReq.query = { idCat: 'no-es-id' };
    await expect(productosController.listarPublico(mockReq as Request, mockRes as Response)).rejects.toMatchObject({
      status: 400,
    });
  });

  it('buscarPorQR y consultarExterno', async () => {
    mockReq.params = { codigo: 'QR123' };
    jest.spyOn(productosService, 'buscarPorQR').mockResolvedValueOnce(null);
    await productosController.buscarPorQR(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(404);

    jest.spyOn(productosService, 'buscarPorQR').mockResolvedValueOnce({ idPro: 1, nombrePro: 'Test' } as any);
    await productosController.buscarPorQR(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith({ idPro: 1, nombrePro: 'Test' });

    jest.spyOn(productosService, 'consultarExterno').mockResolvedValue({ encontrado: true } as any);
    await productosController.consultarExterno(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith({ encontrado: true });
  });

  it('crear debe responder 201 con nuevo producto', async () => {
    mockReq.body = { nombre: 'Nuevo', precio: 10, existencia: 5, idMarca: 1, idCat: 1 };
    jest.spyOn(productosService, 'crear').mockResolvedValue({ idPro: 20 } as any);

    await productosController.crear(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(201);
    expect(mockRes.json).toHaveBeenCalledWith({ idPro: 20 });
  });

  it('presignImagen y confirmarImagen', async () => {
    mockReq.params = { id: 'invalido' };
    await productosController.presignImagen(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.params = { id: '1' };
    mockReq.body = {};
    await productosController.presignImagen(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.body = { mimeType: 'image/png', size: 1234 };
    const presignSpy = jest
      .spyOn(productosService, 'presignImagen')
      .mockResolvedValue({ uploadUrl: 'http://url' } as any);
    await productosController.presignImagen(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith({ uploadUrl: 'http://url' });
    expect(presignSpy).toHaveBeenCalledWith(1, 'image/png', 1234);

    mockReq.body = { mimeType: 'image/png' };
    await productosController.presignImagen(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    // Confirmar
    mockReq.params = { id: 'invalido' };
    await productosController.confirmarImagen(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.params = { id: '1' };
    mockReq.body = {};
    await productosController.confirmarImagen(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.body = { key: 'uploads/productos/1/foto.png' };
    const confirmSpy = jest.spyOn(productosService, 'confirmarImagen').mockResolvedValue({ idPro: 1 } as any);
    await productosController.confirmarImagen(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith({ idPro: 1 });
    expect(confirmSpy).toHaveBeenCalledWith(1, 'uploads/productos/1/foto.png');
  });

  it('actualizar y eliminar validaciones y llamadas', async () => {
    mockReq.params = { id: 'invalido' };
    await productosController.actualizar(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.params = { id: '5' };
    mockReq.body = { nombre: 'Actualizado', precio: 15, existencia: 8, idMarca: 1, idCat: 1 };
    jest.spyOn(productosService, 'actualizar').mockResolvedValue({ idPro: 5, nombrePro: 'Actualizado' } as any);

    await productosController.actualizar(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith({ idPro: 5, nombrePro: 'Actualizado' });

    // Eliminar
    mockReq.params = { id: 'invalido' };
    await productosController.eliminar(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.params = { id: '5' };
    jest.spyOn(productosService, 'eliminar').mockResolvedValue({ message: 'Producto eliminado correctamente' });

    await productosController.eliminar(mockReq as Request, mockRes as Response);
    expect(mockRes.json).toHaveBeenCalledWith({ message: 'Producto eliminado correctamente' });
  });
});
