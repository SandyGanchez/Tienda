import { z } from 'zod';

export const itemPedidoSchema = z.preprocess(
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

export const crearPedidoSchema = z.object({
  uuidPedido: z.string().min(10, { message: 'El identificador uuidPedido no es válido' }),
  idSuc: z.union([z.string(), z.number()]).optional().nullable(),
  items: z.array(itemPedidoSchema).min(1, { message: 'El pedido debe incluir al menos un producto' }),
});

export const rechazarPedidoSchema = z.object({
  motivo: z.string().trim().min(3, { message: 'El motivo debe tener entre 3 y 255 caracteres' }).max(255),
});

export const cancelarPedidoAdminSchema = z.object({
  motivo: z.string().trim().min(3, { message: 'El motivo debe tener entre 3 y 255 caracteres' }).max(255).optional(),
});

export const presignComprobanteSchema = z
  .object({
    mimeType: z.string().trim().max(100).optional(),
    filename: z.string().trim().max(255).optional(),
    nombreOriginal: z.string().trim().max(255).optional(),
    size: z.union([z.number(), z.string()]).optional(),
    contentLength: z.union([z.number(), z.string()]).optional(),
  })
  .refine(
    (data) => Number.isInteger(Number(data.contentLength ?? data.size)) && Number(data.contentLength ?? data.size) >= 1,
    {
      message: 'El tamaño del archivo (size) es obligatorio',
    },
  );

export const confirmarComprobanteSchema = z
  .object({
    key: z.string().trim().max(512).optional(),
    comprobanteUrl: z.string().trim().max(512).optional(),
    publicUrl: z.string().trim().max(512).optional(),
    filename: z.string().trim().max(255).optional(),
    nombreOriginal: z.string().trim().max(255).optional(),
  })
  .refine((data) => Boolean(data.key || data.comprobanteUrl || data.publicUrl), {
    message: 'La clave del comprobante es obligatoria',
  });

export const comprobanteQuerySchema = z.object({
  json: z.enum(['true', 'false']).optional(),
});

export const cambiarEstadoOperativoSchema = z.object({
  estadoActual: z.string().trim().min(1),
  estadoNuevo: z.string().trim().min(1),
});
