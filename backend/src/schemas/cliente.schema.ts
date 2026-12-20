import { z } from 'zod';

const CORREO_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const telefonoSchema = z
  .union([z.string(), z.number()])
  .transform((valor) => String(valor).replace(/[^0-9]/g, ''))
  .refine((valor) => /^\d{10,15}$/.test(valor), {
    message: 'El teléfono debe tener entre 10 y 15 dígitos',
  });

const correoOpcionalSchema = z
  .string()
  .trim()
  .max(150, { message: 'El correo electrónico no puede exceder 150 caracteres' })
  .optional()
  .nullable()
  .refine((valor) => !valor || CORREO_REGEX.test(valor), {
    message: 'El correo electrónico no es válido',
  });

const montoOpcionalSchema = (mensaje: string) =>
  z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .refine(
      (valor) => {
        if (valor === undefined || valor === null || valor === '') return true;
        const numero = Number(valor);
        return Number.isFinite(numero) && numero >= 0;
      },
      { message: mensaje },
    );

export const crearClienteSchema = z.object({
  nombreCliente: z
    .string()
    .trim()
    .min(2, { message: 'El nombre es obligatorio (mínimo 2 caracteres)' })
    .max(100, { message: 'El nombre no puede exceder 100 caracteres' }),
  apellidoPatCliente: z
    .string()
    .trim()
    .max(100, { message: 'El apellido paterno no puede exceder 100 caracteres' })
    .optional()
    .nullable(),
  apellidoMatCliente: z
    .string()
    .trim()
    .max(100, { message: 'El apellido materno no puede exceder 100 caracteres' })
    .optional()
    .nullable(),
  telefono: telefonoSchema,
  correoCliente: correoOpcionalSchema,
  limiteCredito: montoOpcionalSchema('El límite de crédito debe ser un número mayor o igual a cero'),
  deudaInicial: montoOpcionalSchema('La deuda inicial debe ser un número mayor o igual a cero'),
  direccion: z
    .string()
    .trim()
    .max(255, { message: 'La dirección no puede exceder 255 caracteres' })
    .optional()
    .nullable(),
  notas: z.string().trim().max(500, { message: 'Las notas no pueden exceder 500 caracteres' }).optional().nullable(),
});

export const actualizarClienteSchema = crearClienteSchema.omit({ deudaInicial: true });

export const cambiarEstadoClienteSchema = z.object({
  estado: z.boolean({ message: 'El estado es obligatorio' }),
});

export const listarClientesQuerySchema = z.object({
  q: z.string().trim().max(100, { message: 'La búsqueda no puede exceder 100 caracteres' }).optional(),
  estado: z.enum(['todos', 'activos', 'inactivos']).optional(),
  deuda: z.enum(['todas', 'con-deuda', 'sin-deuda']).optional(),
});
