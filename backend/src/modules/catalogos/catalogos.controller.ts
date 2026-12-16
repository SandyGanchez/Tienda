import { Request, Response } from 'express';
import { catalogosService, ICatalogosService } from './catalogos.service';
import { idValido, texto } from '../../utils/formatters';
import { extensionesImagen } from '../../config/s3';

export class CatalogosController {
  constructor(private service: ICatalogosService = catalogosService) {}

  // MARCAS
  async listarMarcas(_req: Request, res: Response): Promise<void> {
    const marcas = await this.service.listarMarcas();
    res.json(marcas);
  }

  async crearMarca(req: Request, res: Response): Promise<void> {
    const body = (req.body || {}) as Record<string, unknown>;
    const marca = await this.service.crearMarca(body.nombre, body.descripcion);
    res.status(201).json(marca);
  }

  async actualizarMarca(req: Request, res: Response): Promise<void> {
    const idMarca = idValido(req.params.id);
    if (!idMarca) {
      res.status(400).json({ message: 'El ID de la marca no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const marca = await this.service.actualizarMarca(idMarca, body.nombre, body.descripcion);
    res.json(marca);
  }

  async eliminarMarca(req: Request, res: Response): Promise<void> {
    const idMarca = idValido(req.params.id);
    if (!idMarca) {
      res.status(400).json({ message: 'El ID de la marca no es válido' });
      return;
    }
    const resultado = await this.service.eliminarMarca(idMarca);
    res.json(resultado);
  }

  // CATEGORÍAS
  async listarCategorias(_req: Request, res: Response): Promise<void> {
    const categorias = await this.service.listarCategorias();
    res.json(categorias);
  }

  async crearCategoria(req: Request, res: Response): Promise<void> {
    const body = (req.body || {}) as Record<string, unknown>;
    const categoria = await this.service.crearCategoria(body.nombre, body.descripcion);
    res.status(201).json(categoria);
  }

  async actualizarCategoria(req: Request, res: Response): Promise<void> {
    const idCat = idValido(req.params.id);
    if (!idCat) {
      res.status(400).json({ message: 'El ID de la categoría no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const categoria = await this.service.actualizarCategoria(idCat, body.nombre, body.descripcion);
    res.json(categoria);
  }

  async eliminarCategoria(req: Request, res: Response): Promise<void> {
    const idCat = idValido(req.params.id);
    if (!idCat) {
      res.status(400).json({ message: 'El ID de la categoría no es válido' });
      return;
    }
    const resultado = await this.service.eliminarCategoria(idCat);
    res.json(resultado);
  }

  // SUCURSALES
  async listarSucursales(_req: Request, res: Response): Promise<void> {
    const sucursales = await this.service.listarSucursales();
    res.json(sucursales);
  }

  async obtenerSucursal(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.params.id);
    if (!idSuc) {
      res.status(400).json({ message: 'El ID de la sucursal no es válido' });
      return;
    }
    const sucursal = await this.service.obtenerSucursal(idSuc);
    if (!sucursal) {
      res.status(404).json({ message: 'Sucursal no encontrada' });
      return;
    }
    res.json(sucursal);
  }

  async crearSucursal(req: Request, res: Response): Promise<void> {
    const body = (req.body || {}) as Record<string, unknown>;
    const sucursal = await this.service.crearSucursal(body);
    res.status(201).json(sucursal);
  }

  async actualizarSucursal(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.params.id);
    if (!idSuc) {
      res.status(400).json({ message: 'El ID de la sucursal no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const sucursal = await this.service.actualizarSucursal(idSuc, body);
    res.json(sucursal);
  }

  async presignLogo(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.params.id);
    if (!idSuc) {
      res.status(400).json({ message: 'El ID de la sucursal no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const mimeType = texto(body.mimeType).toLowerCase();
    const nombreOriginal = texto(body.filename || body.nombreOriginal);
    const contentLength = Number(body.contentLength ?? body.size);
    if (!extensionesImagen.has(mimeType)) {
      res.status(400).json({ message: 'Solo se permiten imágenes JPEG, PNG o WEBP' });
      return;
    }
    if (!Number.isInteger(contentLength) || contentLength < 1) {
      res.status(400).json({ message: 'El tamaño del archivo (size) es obligatorio' });
      return;
    }
    const presigned = await this.service.presignLogo(idSuc, mimeType, contentLength, nombreOriginal);
    res.json(presigned);
  }

  async confirmarLogo(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.params.id);
    if (!idSuc) {
      res.status(400).json({ message: 'El ID de la sucursal no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const key = texto(body.key || body.logoUrl || body.publicUrl);
    if (!key) {
      res.status(400).json({ message: 'La clave del logo es obligatoria' });
      return;
    }
    const sucursal = await this.service.confirmarLogo(idSuc, key);
    res.json(sucursal);
  }

  async eliminarLogo(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.params.id);
    if (!idSuc) {
      res.status(400).json({ message: 'El ID de la sucursal no es válido' });
      return;
    }
    const sucursal = await this.service.eliminarLogo(idSuc);
    res.json(sucursal);
  }

  // CARGOS
  async listarCargos(_req: Request, res: Response): Promise<void> {
    const cargos = await this.service.listarCargos();
    res.json(cargos);
  }

  // TIENDA PÚBLICA
  async listarTiendaPublica(_req: Request, res: Response): Promise<void> {
    const tiendas = await this.service.listarTiendaPublica();
    res.json(tiendas);
  }
}

export const catalogosController = new CatalogosController();
