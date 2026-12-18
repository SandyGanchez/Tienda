import { z } from 'zod';

export const crearMarcaSchema = z.object({
  nombre: z.string().trim().min(1, { message: 'El nombre de la marca es obligatorio' }).max(100),
  descripcion: z.string().trim().max(255).optional().nullable(),
});

export const actualizarMarcaSchema = z.object({
  nombre: z.string().trim().min(1, { message: 'El nombre de la marca es obligatorio' }).max(100),
  descripcion: z.string().trim().max(255).optional().nullable(),
});

export const crearCategoriaSchema = z.object({
  nombre: z.string().trim().min(1, { message: 'El nombre de la categoría es obligatorio' }).max(100),
  descripcion: z.string().trim().max(255).optional().nullable(),
});

export const actualizarCategoriaSchema = z.object({
  nombre: z.string().trim().min(1, { message: 'El nombre de la categoría es obligatorio' }).max(100),
  descripcion: z.string().trim().max(255).optional().nullable(),
});

const sucursalBodyBase = {
  nombre: z.string().trim().max(100).optional(),
  nombreSuc: z.string().trim().max(100).optional(),
  descripcion: z.string().trim().max(255).optional().nullable(),
  descripcionSuc: z.string().trim().max(255).optional().nullable(),
  telefono: z.string().trim().max(15).optional().nullable(),
  telefonoSuc: z.string().trim().max(15).optional().nullable(),
  correo: z.string().trim().max(100).optional().nullable(),
  correoSuc: z.string().trim().max(100).optional().nullable(),
  paginaWeb: z.string().trim().max(100).optional().nullable(),
  paginaWebSuc: z.string().trim().max(100).optional().nullable(),
  redSocial: z.string().trim().max(100).optional().nullable(),
  redSocialSuc: z.string().trim().max(100).optional().nullable(),
};

export const crearSucursalSchema = z
  .object(sucursalBodyBase)
  .refine((data) => Boolean((data.nombreSuc || data.nombre || '').trim()), {
    message: 'El nombre de la sucursal es obligatorio',
  });

export const actualizarSucursalSchema = z
  .object(sucursalBodyBase)
  .refine((data) => Boolean((data.nombreSuc || data.nombre || '').trim()), {
    message: 'El nombre de la sucursal es obligatorio',
  });
