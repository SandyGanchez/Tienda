import request from 'supertest';
import { app } from '../../../src/app';
import { emitirSesionCliente, emitirSesionEmpleado } from '../../../src/utils/security';
import { authRepository } from '../../../src/db/repositories/auth.repository';
import { productoRepository } from '../../../src/db/repositories/producto.repository';
import { sucursalRepository } from '../../../src/db/repositories/sucursal.repository';
import { pedidoRepository } from '../../../src/db/repositories/pedido.repository';
import { storageService } from '../../../src/services/storage.service';

describe('Uploads presign + confirm (ownership, size y MIME)', () => {
  const tokenEmpleado = emitirSesionEmpleado({ idEmp: 1 });
  const tokenCliente = emitirSesionCliente({ idCliente: 10 });

  const presignFake = {
    uploadUrl: 'https://s3.test/upload',
    key: 'uploads/productos/10/foto.jpg',
    publicUrl: 'https://cdn.test.example.com/uploads/productos/10/foto.jpg',
    fileName: 'foto.jpg',
    expiresIn: 900,
    maxBytes: 10 * 1024 * 1024,
  };

  beforeEach(() => {
    jest.spyOn(authRepository, 'findEmpleadoById').mockResolvedValue({
      idEmp: 1,
      idCargo: 1,
      estadoEmp: true,
      cargoNombre: 'ADMINISTRADOR',
      cargo: 'ADMINISTRADOR',
    } as any);
    jest.spyOn(authRepository, 'findClienteById').mockResolvedValue({
      idCliente: 10,
      estadoCliente: true,
      nombreCliente: 'Cliente',
      apellidoPatCliente: 'Test',
      correoCliente: 'cliente@test.com',
    } as any);
    jest.spyOn(productoRepository, 'getProductoById').mockResolvedValue({
      idPro: 10,
      nombrePro: 'Galleta',
      precioVentaPro: 20,
      existenciaPro: 5,
      activoPro: true,
      idMarca: null,
      idCat: null,
    } as any);
    jest.spyOn(sucursalRepository, 'getById').mockResolvedValue({
      idSuc: 1,
      nombreSuc: 'Matriz',
    } as any);
    jest.spyOn(pedidoRepository, 'getPedidoById').mockResolvedValue({
      idPedido: 5,
      idCliente: 10,
      idSuc: 1,
      estado: 'PENDIENTE_PAGO',
      totalPedido: 100,
    } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rechaza sin autorización, token inválido o rol no autorizado', async () => {
    const sinAuth = await request(app).post('/productos/10/presign-imagen').send({
      mimeType: 'image/jpeg',
      size: 1000,
    });
    expect(sinAuth.status).toBe(401);

    const tokenInvalido = await request(app)
      .post('/productos/10/presign-imagen')
      .set('Authorization', 'Bearer token_invalido')
      .send({ mimeType: 'image/jpeg', size: 1000 });
    expect(tokenInvalido.status).toBe(401);

    const clienteEnProducto = await request(app)
      .post('/productos/10/presign-imagen')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ mimeType: 'image/jpeg', size: 1000 });
    expect(clienteEnProducto.status).toBe(401);

    const clienteEnLogo = await request(app)
      .post('/sucursal/1/presign-logo')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ mimeType: 'image/png', size: 1000 });
    expect(clienteEnLogo.status).toBe(401);
  });

  it('rechaza MIME/tamaño inválido o faltante', async () => {
    const sinTamano = await request(app)
      .post('/productos/10/presign-imagen')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .send({ mimeType: 'image/jpeg' });
    expect(sinTamano.status).toBe(400);

    const mimeInvalido = await request(app)
      .post('/productos/10/presign-imagen')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .send({ mimeType: 'application/pdf', size: 1000 });
    expect(mimeInvalido.status).toBe(400);

    const comprobanteMimeInvalido = await request(app)
      .post('/cliente/pedidos/5/presign-comprobante')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ mimeType: 'audio/mp3', size: 1000 });
    expect(comprobanteMimeInvalido.status).toBe(400);
  });

  it('genera presign de producto con owner [idPro], límites y MIME', async () => {
    const storageSpy = jest.spyOn(storageService, 'generarPresignedUpload').mockResolvedValueOnce(presignFake as any);

    const res = await request(app)
      .post('/productos/10/presign-imagen')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .send({ mimeType: 'image/jpeg', filename: 'foto.jpg', size: 1234 });

    expect(res.status).toBe(200);
    expect(res.body.key).toContain('uploads/productos/10/');
    expect(storageSpy).toHaveBeenCalledWith({
      folder: 'productos',
      mimeType: 'image/jpeg',
      contentLength: 1234,
      ownerSegments: [10],
      nombreArchivoOriginal: 'Galleta',
    });
  });

  it('genera presign de logo con owner [idSuc]', async () => {
    const storageSpy = jest.spyOn(storageService, 'generarPresignedUpload').mockResolvedValueOnce({
      ...presignFake,
      key: 'uploads/tienda/1/logo.png',
      publicUrl: 'https://cdn.test.example.com/uploads/tienda/1/logo.png',
      fileName: 'logo.png',
    } as any);

    const res = await request(app)
      .post('/sucursal/1/presign-logo')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .send({ mimeType: 'image/png', filename: 'logo.png', size: 500 });

    expect(res.status).toBe(200);
    expect(storageSpy).toHaveBeenCalledWith({
      folder: 'tienda',
      mimeType: 'image/png',
      contentLength: 500,
      ownerSegments: [1],
      nombreArchivoOriginal: 'logo.png',
    });
  });

  it('genera presign de comprobante con owner [idCliente, idPedido] y sin publicUrl', async () => {
    const storageSpy = jest.spyOn(storageService, 'generarPresignedUpload').mockResolvedValueOnce({
      uploadUrl: 'https://s3.test/upload',
      key: 'comprobantes/10/5/comprobante.pdf',
      fileName: 'comprobante.pdf',
      expiresIn: 900,
      maxBytes: 10 * 1024 * 1024,
    } as any);

    const res = await request(app)
      .post('/cliente/pedidos/5/presign-comprobante')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ mimeType: 'application/pdf', filename: 'comprobante.pdf', size: 2048 });

    expect(res.status).toBe(200);
    expect(res.body.idPedido).toBe(5);
    expect(res.body.publicUrl).toBeUndefined();
    expect(storageSpy).toHaveBeenCalledWith({
      folder: 'comprobantes',
      mimeType: 'application/pdf',
      contentLength: 2048,
      ownerSegments: [10, 5],
      nombreArchivoOriginal: 'comprobante.pdf',
    });
  });

  it('confirmar-imagen rechaza key de otro producto antes de consultar S3', async () => {
    const verifySpy = jest.spyOn(storageService, 'verificarSubida');

    const res = await request(app)
      .post('/productos/10/confirmar-imagen')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .send({ key: 'uploads/productos/11/foto.jpg' });

    expect(res.status).toBe(400);
    expect(verifySpy).not.toHaveBeenCalled();
  });

  it('elimina endpoints legacy de subida directa y el presign genérico; no sirve /uploads estático', async () => {
    const legacyProducto = await request(app)
      .post('/productos/10/imagen')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .attach('imagen', Buffer.from('fake'), 'foto.jpg');
    expect(legacyProducto.status).toBe(404);

    const legacyLogo = await request(app)
      .post('/sucursal/1/logo')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .attach('logo', Buffer.from('fake'), 'logo.png');
    expect(legacyLogo.status).toBe(404);

    const legacyComprobante = await request(app)
      .post('/cliente/pedidos/5/comprobante')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .attach('comprobante', Buffer.from('fake'), 'comprobante.pdf');
    expect(legacyComprobante.status).toBe(404);

    const genericPresign = await request(app)
      .post('/uploads/presign')
      .set('Authorization', `Bearer ${tokenEmpleado}`)
      .send({ tipo: 'PRODUCTO', mimeType: 'image/jpeg' });
    expect(genericPresign.status).toBe(404);

    const staticFile = await request(app).get('/uploads/productos/foto.jpg');
    expect(staticFile.status).toBe(404);
  });
});
