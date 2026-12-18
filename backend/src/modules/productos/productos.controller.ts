import { Request, Response } from 'express';
import {
  productosService,
  IProductosService,
  CATALOGO_PUBLICO_LIMITE_MAX,
  type OpcionesCatalogoPublico,
} from './productos.service';
import { idValido, texto, errorFuncional } from '../../utils/formatters';
import { decodificarCursor } from '../../db/base.repository';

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

  async listarPublico(req: Request, res: Response): Promise<void> {
    const query = (req?.query || {}) as Record<string, unknown>;
    const esPaginada = ['limit', 'cursor', 'q', 'idCat', 'idMarca'].some((clave) => query[clave] !== undefined);
    if (!esPaginada) {
      const productos = await this.service.listarPublico();
      res.json(productos);
      return;
    }

    const resultado = await this.service.listarPublicoPaginado(this.parsearOpcionesCatalogo(query));
    res.json(resultado);
  }

  private parsearOpcionesCatalogo(query: Record<string, unknown>): OpcionesCatalogoPublico {
    let limit: number | undefined;
    if (query['limit'] !== undefined && query['limit'] !== '') {
      limit = Number(query['limit']);
      if (!Number.isInteger(limit) || limit < 1 || limit > CATALOGO_PUBLICO_LIMITE_MAX) {
        throw errorFuncional(`El límite de productos debe ser un entero entre 1 y ${CATALOGO_PUBLICO_LIMITE_MAX}`, 400);
      }
    }

    const cursor = texto(query['cursor']) || null;
    if (cursor) {
      if (cursor.length > 4096) throw errorFuncional('Cursor de paginación no válido', 400);
      try {
        decodificarCursor(cursor);
      } catch {
        throw errorFuncional('Cursor de paginación no válido', 400);
      }
    }

    const q = texto(query['q']) || null;
    if (q && q.length > 100) {
      throw errorFuncional('La búsqueda no puede superar 100 caracteres', 400);
    }

    let idCat: number | null = null;
    if (query['idCat'] !== undefined && query['idCat'] !== '') {
      idCat = idValido(query['idCat']);
      if (idCat === null) throw errorFuncional('La categoría indicada no es válida', 400);
    }

    let idMarca: number | null = null;
    if (query['idMarca'] !== undefined && query['idMarca'] !== '') {
      idMarca = idValido(query['idMarca']);
      if (idMarca === null) throw errorFuncional('La marca indicada no es válida', 400);
    }

    return { limit, cursor, q, idCat, idMarca };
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
