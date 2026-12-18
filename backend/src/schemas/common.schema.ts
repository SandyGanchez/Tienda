import { z } from 'zod';
import { idValido } from '../utils/formatters';

export const idParamSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, { message: 'El identificador no es válido' })
    .max(64, { message: 'El identificador no es válido' })
    .refine((valor) => idValido(valor) !== null, { message: 'El identificador no es válido' }),
});

export const codigoParamSchema = z.object({
  codigo: z
    .string()
    .trim()
    .min(1, { message: 'El código es obligatorio' })
    .max(150, { message: 'El código es demasiado largo' }),
});

export const tamanoArchivoSchema = z
  .union([z.number(), z.string()])
  .transform((valor) => Number(valor))
  .refine((valor) => Number.isInteger(valor) && valor >= 1 && valor <= 10 * 1024 * 1024, {
    message: 'El tamaño del archivo debe estar entre 1 byte y 10 MB',
  });

export const presignImagenBodySchema = z
  .object({
    mimeType: z.string().trim().min(1, { message: 'El mimeType es obligatorio' }).max(100),
    filename: z.string().trim().max(255).optional(),
    nombreOriginal: z.string().trim().max(255).optional(),
    size: z.union([z.number(), z.string()]).optional(),
    contentLength: z.union([z.number(), z.string()]).optional(),
  })
  .refine((data) => data.size !== undefined || data.contentLength !== undefined, {
    message: 'El tamaño del archivo (size) es obligatorio',
  });

export const confirmarImagenBodySchema = z
  .object({
    key: z.string().trim().max(512).optional(),
    imagenUrl: z.string().trim().max(512).optional(),
    publicUrl: z.string().trim().max(512).optional(),
    filename: z.string().trim().max(255).optional(),
    nombreOriginal: z.string().trim().max(255).optional(),
  })
  .refine((data) => Boolean(data.key || data.imagenUrl || data.publicUrl), {
    message: 'La clave de la imagen es obligatoria',
  });
