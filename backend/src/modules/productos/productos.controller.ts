import { Request, Response } from 'express';
import { productosService, IProductosService } from './productos.service';
import { idValido, texto } from '../../utils/formatters';

/**
 * ProductosController: Controlador HTTP desacoplado mediante el Principio de Inversión
 * de Dependencias (DIP). Acepta IProductosService mediante inyección en constructor.
 */
export class ProductosController {
  constructor(private service: IProductosService = productosService) {}

  async listarAdmin(_req: Request, res: Response): Promise<void> {
    const productos = await this.service.listarAdmin();
    res.json(productos);
  }

  async listarPos(_req: Request, res: Response): Promise<void> {
    const productos = await this.service.listarPos();
    res.json(productos);
  }

  async listarPublico(_req: Request, res: Response): Promise<void> {
    const productos = await this.service.listarPublico();
    res.json(productos);
  }

  async buscarPorQR(req: Request, res: Response): Promise<void> {
    const codigo = texto(req.params.codigo);
    const producto = await this.service.buscarPorQR(codigo);
    if (!producto) {
      res.status(404).json({ message: 'Producto no encontrado' });
      return;
    }
    res.json(producto);
  }

  async consultarExterno(req: Request, res: Response): Promise<void> {
    const codigo = texto(req.params.codigo);
    const info = await this.service.consultarExterno(codigo);
    res.json(info);
  }

  async crear(req: Request, res: Response): Promise<void> {
    const body = (req.body || {}) as Record<string, unknown>;
    const nuevo = await this.service.crear(body);
    res.status(201).json(nuevo);
  }

  async presignImagen(req: Request, res: Response): Promise<void> {
    const idPro = idValido(req.params.id);
    if (!idPro) {
      res.status(400).json({ message: 'El ID del producto no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const mimeType = texto(body.mimeType).toLowerCase();
    const contentLength = Number(body.contentLength ?? body.size);
    if (!mimeType) {
      res.status(400).json({ message: 'El mimeType es obligatorio' });
      return;
    }
    if (!Number.isInteger(contentLength) || contentLength < 1) {
      res.status(400).json({ message: 'El tamaño del archivo (size) es obligatorio' });
      return;
    }

    const data = await this.service.presignImagen(idPro, mimeType, contentLength);
    res.json(data);
  }

  async confirmarImagen(req: Request, res: Response): Promise<void> {
    const idPro = idValido(req.params.id);
    if (!idPro) {
      res.status(400).json({ message: 'El ID del producto no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const key = texto(body.key) || texto(body.imagenUrl) || texto(body.publicUrl);
    if (!key) {
      res.status(400).json({ message: 'La clave de la imagen es obligatoria' });
      return;
    }

    const producto = await this.service.confirmarImagen(idPro, key);
    res.json(producto);
  }

  async actualizar(req: Request, res: Response): Promise<void> {
    const idPro = idValido(req.params.id);
    if (!idPro) {
      res.status(400).json({ message: 'El ID del producto no es válido' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const producto = await this.service.actualizar(idPro, body);
    res.json(producto);
  }

  async eliminar(req: Request, res: Response): Promise<void> {
    const idPro = idValido(req.params.id);
    if (!idPro) {
      res.status(400).json({ message: 'El ID del producto no es válido' });
      return;
    }

    const resultado = await this.service.eliminar(idPro);
    res.json(resultado);
  }
}

export const productosController = new ProductosController();
