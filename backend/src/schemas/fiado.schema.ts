import { z } from 'zod';
import { crearClienteSchema } from './cliente.schema';

export const registrarAbonoSchema = z.object({
  uuidAbono: z.string().min(10).optional().nullable(),
  monto: z.union([z.number(), z.string()]).refine(
    (val) => {
      const num = Number(val);
      return !isNaN(num) && num > 0;
    },
    { message: 'El monto del abono debe ser mayor a cero' },
  ),
  metodoPago: z.enum(['EFECTIVO', 'TRANSFERENCIA', 'TARJETA']).default('EFECTIVO'),
  concepto: z.string().max(255).optional().nullable(),
});

export const clienteRapidoSchema = crearClienteSchema;

export const registrarCargoSchema = z.object({
  monto: z.union([z.number(), z.string()]).refine(
    (val) => {
      const num = Number(val);
      return !isNaN(num) && num > 0;
    },
    { message: 'El monto del cargo debe ser mayor a cero' },
  ),
  concepto: z
    .string()
    .trim()
    .min(2, { message: 'El concepto del cargo es obligatorio' })
    .max(255, { message: 'El concepto no puede exceder 255 caracteres' }),
});
