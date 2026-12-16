import { encodeId } from '../utils/formatters';
import { normalizarUrlArchivoPublico } from '../config/s3';

export interface ProductoDtoInput {
  idPro?: number;
  nombrePro?: string;
  precioVentaPro?: number;
  costoPro?: number | null;
  existenciaPro?: number;
  stockMinimoPro?: number | null;
  tamanoPro?: string | null;
  presentacionPro?: string | null;
  tipoPro?: string | null;
  codigoQR?: string | null;
  skuPro?: string | null;
  imagenPro?: string | null;
  activoPro?: boolean;
  idMarca?: number | null;
  idCat?: number | null;
  nombreMarca?: string | null;
  marcaNombre?: string | null;
  nombreCat?: string | null;
  categoriaNombre?: string | null;
  marca?: { idMarca?: number; id?: number; nombreMarca?: string; nombre?: string };
  categoria?: { idCat?: number; id?: number; nombreCat?: string; nombre?: string };
}

export interface ProductoDto {
  id: string | null;
  nombre: string | undefined;
  precio: number;
  precioVenta: number;
  costo: number | null;
  existencia: number;
  stockMinimo: number | null;
  tamano: string | null;
  presentacion: string | null;
  tipo: string | null;
  codigoQR: string | null;
  sku: string | null;
  imagen: string | null;
  activo: boolean;
  idMarca: string | null;
  idCat: string | null;
  marca: { id: string | null; nombre: string | null } | null;
  categoria: { id: string | null; nombre: string | null } | null;
}

export type ProductoListDto = Omit<ProductoDto, 'tamano' | 'presentacion' | 'tipo'>;

const marcaId = (p: ProductoDtoInput) => p.idMarca || p.marca?.idMarca || p.marca?.id;
const categoriaId = (p: ProductoDtoInput) => p.idCat || p.categoria?.idCat || p.categoria?.id;

export const toProductoDto = (producto: ProductoDtoInput | null): ProductoDto | null => {
  if (!producto) return null;
  const prodId = encodeId(producto.idPro);
  return {
    id: prodId,
    nombre: producto.nombrePro,
    precio: Number(producto.precioVentaPro),
    precioVenta: Number(producto.precioVentaPro),
    costo: producto.costoPro !== null && producto.costoPro !== undefined ? Number(producto.costoPro) : null,
    existencia: producto.existenciaPro ?? 0,
    stockMinimo:
      producto.stockMinimoPro !== null && producto.stockMinimoPro !== undefined
        ? Number(producto.stockMinimoPro)
        : null,
    tamano: producto.tamanoPro || null,
    presentacion: producto.presentacionPro || null,
    tipo: producto.tipoPro || null,
    codigoQR: producto.codigoQR || null,
    sku: producto.skuPro || null,
    imagen: normalizarUrlArchivoPublico(producto.imagenPro),
    activo: Boolean(producto.activoPro),
    idMarca: encodeId(marcaId(producto)) || null,
    idCat: encodeId(categoriaId(producto)) || null,
    marca:
      producto.idMarca || producto.marca || producto.nombreMarca || producto.marcaNombre
        ? {
            id: encodeId(marcaId(producto)) || null,
            nombre:
              producto.marca?.nombreMarca ||
              producto.marca?.nombre ||
              producto.nombreMarca ||
              producto.marcaNombre ||
              null,
          }
        : null,
    categoria:
      producto.idCat || producto.categoria || producto.nombreCat || producto.categoriaNombre
        ? {
            id: encodeId(categoriaId(producto)) || null,
            nombre:
              producto.categoria?.nombreCat ||
              producto.categoria?.nombre ||
              producto.nombreCat ||
              producto.categoriaNombre ||
              null,
          }
        : null,
  };
};

export const toProductoListDto = (producto: ProductoDtoInput | null): ProductoListDto | null => {
  if (!producto) return null;
  const prodId = encodeId(producto.idPro);
  return {
    id: prodId,
    nombre: producto.nombrePro,
    precio: Number(producto.precioVentaPro),
    precioVenta: Number(producto.precioVentaPro),
    costo: producto.costoPro !== null && producto.costoPro !== undefined ? Number(producto.costoPro) : null,
    existencia: producto.existenciaPro ?? 0,
    stockMinimo:
      producto.stockMinimoPro !== null && producto.stockMinimoPro !== undefined
        ? Number(producto.stockMinimoPro)
        : null,
    codigoQR: producto.codigoQR || null,
    sku: producto.skuPro || null,
    imagen: normalizarUrlArchivoPublico(producto.imagenPro),
    activo: Boolean(producto.activoPro),
    idMarca: encodeId(marcaId(producto)) || null,
    idCat: encodeId(categoriaId(producto)) || null,
    marca:
      producto.idMarca || producto.marca || producto.nombreMarca || producto.marcaNombre
        ? {
            id: encodeId(marcaId(producto)) || null,
            nombre:
              producto.marca?.nombreMarca ||
              producto.marca?.nombre ||
              producto.nombreMarca ||
              producto.marcaNombre ||
              null,
          }
        : null,
    categoria:
      producto.idCat || producto.categoria || producto.nombreCat || producto.categoriaNombre
        ? {
            id: encodeId(categoriaId(producto)) || null,
            nombre:
              producto.categoria?.nombreCat ||
              producto.categoria?.nombre ||
              producto.nombreCat ||
              producto.categoriaNombre ||
              null,
          }
        : null,
  };
};
