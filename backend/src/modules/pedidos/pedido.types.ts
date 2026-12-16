export type EstadoPedido =
  | 'PENDIENTE_PAGO'
  | 'PENDIENTE'
  | 'EN_REVISION'
  | 'REVISION_COMPROBANTE'
  | 'PAGADO'
  | 'RECHAZADO'
  | 'LISTO'
  | 'ENTREGADO'
  | 'CANCELADO'
  | 'EXPIRADO';

export interface DetallePedidoItem {
  idPro: number;
  nombrePro: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  imagenPro?: string | null;
}

export interface PedidoClienteEntity {
  idPedido: number;
  uuidPedido?: string;
  idCliente: number;
  idSuc: number;
  clienteNombre?: string;
  clienteCorreo?: string;
  clienteTelefono?: string;
  totalPedido: number;
  estado: EstadoPedido;
  metodoPago: string;
  comprobanteUrl?: string | null;
  comprobanteRuta?: string | null;
  comprobanteNombre?: string | null;
  comprobanteMime?: string | null;
  fechaComprobante?: string | null;
  fechaLimitePago?: string | null;
  motivoRechazo?: string | null;
  motivoCancelacion?: string | null;
  fechaCreacion: string;
  fechaActualizacion?: string;
  fechaRevision?: string | null;
  idEmpRevisa?: number | null;
  idEmpCancela?: number | null;
  idVenta?: number | null;
  detalles: DetallePedidoItem[];
}

export interface CrearPedidoInput {
  idCliente: number;
  idSuc: number;
  uuidPedido?: string;
  clienteNombre?: string;
  clienteCorreo?: string;
  clienteTelefono?: string;
  totalPedido: number;
  metodoPago?: string;
  fechaLimitePago?: string;
  comprobanteUrl?: string;
  items: Array<{
    idPro: number;
    cantidad: number;
    precioUnitario: number;
    nombrePro?: string;
    imagenPro?: string;
  }>;
}
