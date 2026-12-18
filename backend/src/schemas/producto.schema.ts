import { z } from 'zod';
import { idValido } from '../utils/formatters';

export const baseProductoSchema = z.object({
  nombre: z.string().trim().min(1, { message: 'El nombre del producto es obligatorio' }).max(150),
  precio: z.union([z.number(), z.string()]).optional(),
  precioVenta: z.union([z.number(), z.string()]).optional(),
  costo: z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .refine((v) => v === null || v === undefined || v === '' || (!isNaN(Number(v)) && Number(v) >= 0), {
      message: 'El costo debe ser un número válido mayor o igual a cero',
    }),
  existencia: z.union([z.number(), z.string()]).refine((v) => Number.isInteger(Number(v)) && Number(v) >= 0, {
    message: 'La existencia debe ser un número entero mayor o igual a cero',
  }),
  stockMinimo: z.union([z.number(), z.string()]).optional().nullable(),
  codigoQR: z.string().trim().max(100).optional().nullable(),
  sku: z.string().trim().max(100).optional().nullable(),
  tamano: z.string().trim().max(100).optional().nullable(),
  presentacion: z.string().trim().max(100).optional().nullable(),
  tipo: z.string().trim().max(100).optional().nullable(),
  imagen: z.string().trim().optional().nullable(),
  activo: z.boolean().optional(),
  idMarca: z.union([z.string(), z.number()], { message: 'La marca es obligatoria' }),
  idCat: z.union([z.string(), z.number()], { message: 'La categoría es obligatoria' }),
});

export const crearProductoSchema = baseProductoSchema.refine(
  (d) => {
    const p = d.precio !== undefined ? d.precio : d.precioVenta;
    return p !== undefined && !isNaN(Number(p)) && Number(p) >= 0;
  },
  {
    message: 'El precio de venta debe ser un número válido mayor o igual a cero',
  },
);

export const actualizarProductoSchema = baseProductoSchema.partial();

const filtroIdPublicoSchema = z
  .string()
  .trim()
  .min(1, { message: 'El identificador del filtro no es válido' })
  .max(64, { message: 'El identificador del filtro no es válido' })
  .refine((valor) => idValido(valor) !== null, { message: 'El identificador del filtro no es válido' });

export const productosPublicosQuerySchema = z.object({
  limit: z
    .union([z.number(), z.string()])
    .transform((valor) => Number(valor))
    .refine((valor) => Number.isInteger(valor) && valor >= 1 && valor <= 50, {
      message: 'El límite de productos debe ser un entero entre 1 y 50',
    })
    .optional(),
  cursor: z.string().trim().max(4096, { message: 'Cursor de paginación no válido' }).optional(),
  q: z.string().trim().max(100, { message: 'La búsqueda no puede superar 100 caracteres' }).optional(),
  idCat: filtroIdPublicoSchema.optional(),
  idMarca: filtroIdPublicoSchema.optional(),
});
