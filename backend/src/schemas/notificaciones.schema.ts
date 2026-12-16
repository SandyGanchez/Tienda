import { z } from 'zod';

export const registrarTokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(1, { message: 'El token FCM es requerido' })
    .max(4096, { message: 'El token FCM no es válido' }),
  plataforma: z.string().trim().max(20).optional().nullable(),
  dispositivo: z.string().trim().max(200).optional().nullable(),
});

export const eliminarTokenParamsSchema = z.object({
  token: z.string().trim().min(1, { message: 'El token FCM es requerido' }).max(4096),
});
