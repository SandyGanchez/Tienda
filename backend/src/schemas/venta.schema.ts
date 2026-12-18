import { z } from 'zod';

export const itemVentaSchema = z.preprocess(
  (data: unknown) => {
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const registro = data as Record<string, unknown>;
      const idPro = registro.idPro ?? registro.id ?? registro.productoId;
      return {
        ...registro,
        idPro,
      };
    }
    return data;
  },
  z.object({
    idPro: z.union([z.string(), z.number()], {
      message: 'El identificador del producto es requerido',
    }),
    id: z.union([z.string(), z.number()]).optional(),
    productoId: z.union([z.string(), z.number()]).optional(),
    cantidad: z
      .number()
      .int({ message: 'La cantidad debe ser un entero' })
      .positive({ message: 'La cantidad debe ser mayor a cero' }),
  }),
);

export const crearVentaSchema = z
  .object({
    uuidVenta: z.string().min(10, { message: 'El identificador uuidVenta no es válido' }),
    metodoPago: z.enum(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA', 'FIADO'], {
      message: 'Método de pago debe ser EFECTIVO, TARJETA, TRANSFERENCIA o FIADO',
    }),
    idCliente: z.union([z.number(), z.string()]).optional().nullable(),
    clienteNombre: z.string().max(200).optional().nullable(),
    montoRecibido: z.union([z.number(), z.string()]).optional().nullable(),
    items: z.array(itemVentaSchema).default([]),
    nota: z.string().max(500).optional().nullable(),
    montoNota: z.union([z.number(), z.string()]).optional().nullable(),
    forzarVenta: z.boolean().optional(),
    permitirSobregiro: z.boolean().optional(),
  })
  .refine((data) => (Array.isArray(data.items) && data.items.length > 0) || Number(data.montoNota || 0) > 0, {
    message: 'La venta debe contener al menos un producto o un importe adicional',
  })
  .refine((data) => data.metodoPago !== 'FIADO' || Boolean(data.idCliente), {
    message: 'Para ventas a crédito (FIADO) es obligatorio seleccionar un cliente',
  });

export const cancelarVentaSchema = z.object({
  motivo: z.string().trim().min(3, { message: 'El motivo debe tener entre 3 y 255 caracteres' }).max(255),
});
