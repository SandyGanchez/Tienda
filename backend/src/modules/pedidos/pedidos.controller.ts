import path from 'path';
import { Request, Response } from 'express';
import { pedidosService, IPedidosService } from './pedidos.service';
import { idValido, texto } from '../../utils/formatters';
import { extensionesComprobante } from '../../config/s3';

export class PedidosController {
  constructor(private service: IPedidosService = pedidosService) {}

  private cuerpo(req: Request): Record<string, unknown> {
    return (req.body || {}) as Record<string, unknown>;
  }

  // CLIENTE
  async crearPedido(req: Request, res: Response): Promise<void> {
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const pedido = await this.service.crearPedidoCliente(req.cliente.idCliente, this.cuerpo(req));
    res.status(201).json(pedido);
  }

  async listarPedidosCliente(req: Request, res: Response): Promise<void> {
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    // GET es de solo lectura: la limpieza de expirados es best-effort y no bloquea la respuesta.
    void Promise.resolve(this.service.liberarPedidosExpirados(req.cliente.idCliente)).catch(() => undefined);
    const pedidos = await this.service.listarPedidosCliente(req.cliente.idCliente);
    res.json(pedidos);
  }

  async obtenerPedidoCliente(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    void Promise.resolve(this.service.liberarPedidosExpirados(req.cliente.idCliente)).catch(() => undefined);
    const pedido = await this.service.obtenerPedidoSeguro(idPedido, req.cliente.idCliente);
    if (!pedido) {
      res.status(404).json({ message: 'Pedido no encontrado.' });
      return;
    }
    res.json(pedido);
  }

  async cancelarPedidoCliente(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const pedido = await this.service.cancelarPedidoCliente(idPedido, req.cliente.idCliente);
    res.json(pedido);
  }

  async presignComprobante(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const body = this.cuerpo(req);
    let mimeType = texto(body.mimeType).toLowerCase();
    const filename = texto(body.filename || body.nombreOriginal);

    if (!extensionesComprobante.has(mimeType)) {
      const ext = (filename ? path.extname(filename) : '').toLowerCase();
      if (ext === '.jpg' || ext === '.jpeg') mimeType = 'image/jpeg';
      else if (ext === '.png') mimeType = 'image/png';
      else if (ext === '.webp') mimeType = 'image/webp';
      else if (ext === '.pdf') mimeType = 'application/pdf';
    }

    if (!extensionesComprobante.has(mimeType)) {
      res.status(400).json({ message: 'Solo se permiten imágenes JPEG, PNG, WEBP o documentos PDF.' });
      return;
    }
    const contentLength = Number(body.contentLength ?? body.size);
    if (!Number.isInteger(contentLength) || contentLength < 1) {
      res.status(400).json({ message: 'El tamaño del archivo (size) es obligatorio.' });
      return;
    }

    const presigned = await this.service.presignComprobante(
      idPedido,
      req.cliente.idCliente,
      mimeType,
      contentLength,
      filename || undefined,
    );
    res.json({ ...presigned, idPedido });
  }

  async confirmarComprobante(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const body = this.cuerpo(req);
    const key = texto(body.key || body.comprobanteUrl || body.publicUrl);
    const filename = texto(body.filename || body.nombreOriginal);

    if (!key) {
      res.status(400).json({ message: 'La clave del comprobante es obligatoria.' });
      return;
    }

    const pedido = await this.service.confirmarComprobante(idPedido, req.cliente.idCliente, key, filename || undefined);
    res.json(pedido);
  }

  async verComprobanteCliente(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const pedido = await this.service.obtenerPedidoSeguro(idPedido, req.cliente.idCliente);
    if (!pedido) {
      res.status(404).json({ message: 'Comprobante no encontrado.' });
      return;
    }
    if (pedido.comprobanteUrl) {
      const query = (req.query || {}) as Record<string, unknown>;
      if (query.json === 'true') {
        res.json({
          downloadUrl: pedido.comprobanteUrl,
          key: pedido.comprobante?.url,
          mime: pedido.comprobante?.mime,
          nombre: pedido.comprobante?.nombre,
        });
        return;
      }
      res.redirect(pedido.comprobanteUrl);
      return;
    }
    res.status(404).json({ message: 'Comprobante no encontrado.' });
  }

  // ADMIN
  async listarPedidosAdmin(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc) {
      res.status(409).json({ message: 'El administrador no tiene una sucursal asignada.' });
      return;
    }
    void Promise.resolve(this.service.liberarPedidosExpirados(undefined, idSuc)).catch(() => undefined);
    const pedidos = await this.service.listarPedidosAdmin(idSuc);
    res.json(pedidos);
  }

  async obtenerPedidoAdmin(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc) {
      res.status(409).json({ message: 'El administrador no tiene una sucursal asignada.' });
      return;
    }
    const pedido = await this.service.obtenerPedidoAdmin(idPedido, idSuc);
    if (!pedido) {
      res.status(404).json({ message: 'Pedido no encontrado.' });
      return;
    }
    res.json(pedido);
  }

  async verComprobanteAdmin(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc) {
      res.status(409).json({ message: 'El administrador no tiene una sucursal asignada.' });
      return;
    }
    const pedido = await this.service.obtenerPedidoAdmin(idPedido, idSuc);
    if (!pedido) {
      res.status(404).json({ message: 'Comprobante no encontrado.' });
      return;
    }
    if (pedido.comprobanteUrl) {
      const query = (req.query || {}) as Record<string, unknown>;
      if (query.json === 'true') {
        res.json({
          downloadUrl: pedido.comprobanteUrl,
          key: pedido.comprobante?.url,
          mime: pedido.comprobante?.mime,
          nombre: pedido.comprobante?.nombre,
        });
        return;
      }
      res.redirect(pedido.comprobanteUrl);
      return;
    }
    res.status(404).json({ message: 'Comprobante no encontrado.' });
  }

  async rechazarPedidoAdmin(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc || !req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const body = this.cuerpo(req);
    const pedido = await this.service.rechazarPedidoAdmin(idPedido, idSuc, req.empleado.idEmp, texto(body.motivo));
    res.json(pedido);
  }

  async cancelarPedidoAdmin(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc || !req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const body = this.cuerpo(req);
    const pedido = await this.service.cancelarPedidoAdmin(
      idPedido,
      idSuc,
      req.empleado.idEmp,
      typeof body.motivo === 'string' ? body.motivo : undefined,
    );
    res.json(pedido);
  }

  async aprobarPedidoAdmin(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc || !req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    const pedido = await this.service.aprobarPedidoAdmin(idPedido, idSuc, req.empleado.idEmp);
    res.json(pedido);
  }

  async cambiarEstadoListo(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc) {
      res.status(409).json({ message: 'El administrador no tiene una sucursal asignada.' });
      return;
    }
    const pedido = await this.service.cambiarEstadoOperativo(idPedido, idSuc, 'PAGADO', 'LISTO');
    res.json(pedido);
  }

  async cambiarEstadoEntregar(req: Request, res: Response): Promise<void> {
    const idPedido = idValido(req.params.id);
    if (!idPedido) {
      res.status(400).json({ message: 'El pedido no es válido.' });
      return;
    }
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc) {
      res.status(409).json({ message: 'El administrador no tiene una sucursal asignada.' });
      return;
    }
    const pedido = await this.service.cambiarEstadoOperativo(idPedido, idSuc, 'LISTO', 'ENTREGADO');
    res.json(pedido);
  }
}

export const pedidosController = new PedidosController();
