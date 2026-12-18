import { encodeId } from '../utils/formatters';
import { normalizarUrlArchivoPublico } from '../config/s3';

export function folioPedido(idPedido: number): string {
  return `PED-${String(idPedido).padStart(6, '0')}`;
}

export interface ConfiguracionTransferenciaDtoInput {
  idConfiguracion?: number;
  idSuc?: number;
  banco?: string;
  titular?: string;
  clabe?: string | null;
  numeroCuenta?: string | null;
  instrucciones?: string | null;
  activo?: boolean;
  fechaActualizacion?: string;
}

export interface ConfiguracionTransferenciaNormalizada {
  banco: string | undefined;
  titular: string | undefined;
  clabe: string | null | undefined;
  numeroCuenta: string | null | undefined;
  instrucciones: string | null | undefined;
  idConfiguracion?: number;
  idSuc?: number;
  activo?: boolean;
  fechaActualizacion?: string;
}

export function normalizarConfiguracionTransferencia(
  row: ConfiguracionTransferenciaDtoInput | null,
  incluirAdministrativo = false,
): ConfiguracionTransferenciaNormalizada | null {
  if (!row) return null;
  const configuracion = {
    banco: row.banco,
    titular: row.titular,
    clabe: row.clabe,
    numeroCuenta: row.numeroCuenta,
    instrucciones: row.instrucciones,
  };
  return incluirAdministrativo
    ? {
        idConfiguracion: Number(row.idConfiguracion),
        idSuc: Number(row.idSuc),
        ...configuracion,
        activo: Boolean(row.activo),
        fechaActualizacion: row.fechaActualizacion,
      }
    : configuracion;
}

export interface DetallePedidoDtoInput {
  idPro?: number;
  id?: number | string;
  productoId?: number;
  nombrePro?: string;
  nombre?: string;
  producto?: { nombrePro?: string; tamanoPro?: string; presentacionPro?: string; imagenPro?: string | null };
  imagenPro?: string | null;
  imagen?: string | null;
  presentacion?: string | null;
  cantidad?: number;
  precioUnitario?: number;
  subtotal?: number;
}

export interface DetallePedidoDto {
  id: string | null;
  productoId: string | null;
  nombre: string;
  imagen: string | null;
  presentacion: string | null;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
}

export function normalizarDetallePedido(d: DetallePedidoDtoInput): DetallePedidoDto {
  const prodId = encodeId(Number(d.idPro || d.id || d.productoId) || 0);
  return {
    id: prodId,
    productoId: prodId,
    nombre: d.producto?.nombrePro || d.nombrePro || d.nombre || 'Producto',
    imagen: normalizarUrlArchivoPublico(d.producto?.imagenPro || d.imagenPro || d.imagen || null),
    presentacion:
      d.presentacion ?? ([d.producto?.tamanoPro, d.producto?.presentacionPro].filter(Boolean).join(' · ') || null),
    cantidad: Number(d.cantidad || 0),
    precioUnitario: Number(d.precioUnitario || 0),
    subtotal: Number(d.subtotal || 0),
  };
}

export interface PedidoDtoInput {
  idPedido?: number;
  uuidPedido?: string;
  idCliente?: number;
  fechaPedido?: string;
  fechaLimitePago?: string | null;
  estado?: string;
  total?: number;
  totalPedido?: number;
  comprobanteRuta?: string | null;
  comprobanteUrl?: string | null;
  fechaComprobante?: string | null;
  motivoRechazo?: string | null;
  idVenta?: number | null;
  fechaRevision?: string | null;
  cliente?: {
    idCliente?: number;
    nombreCliente?: string;
    apellidoPatCliente?: string | null;
    apellidoMatCliente?: string | null;
    correoCliente?: string;
    fotoPerfil?: string | null;
  };
}

export interface PedidoNormalizado {
  id: string | null;
  folio: string;
  uuidPedido: string | undefined;
  fechaPedido: string | undefined;
  fechaLimitePago: string | null | undefined;
  estado: string | undefined;
  total: number;
  tieneComprobante: boolean;
  fechaComprobante: string | null | undefined;
  motivoRechazo: string | null | undefined;
  ventaId: string | null;
  fechaRevision: string | null | undefined;
}

export function normalizarPedido(row: PedidoDtoInput): PedidoNormalizado {
  const encodedId = encodeId(Number(row.idPedido));
  return {
    id: encodedId,
    folio: folioPedido(Number(row.idPedido)),
    uuidPedido: row.uuidPedido,
    fechaPedido: row.fechaPedido,
    fechaLimitePago: row.fechaLimitePago,
    estado: row.estado,
    total: Number(row.total ?? row.totalPedido ?? 0),
    tieneComprobante: Boolean(row.comprobanteRuta || row.comprobanteUrl),
    fechaComprobante: row.fechaComprobante || null,
    motivoRechazo: row.motivoRechazo || null,
    ventaId: row.idVenta === null || row.idVenta === undefined ? null : encodeId(Number(row.idVenta)),
    fechaRevision: row.fechaRevision || null,
  };
}

export function normalizarPedidoAdmin(row: PedidoDtoInput) {
  const clienteId = encodeId(Number(row.cliente?.idCliente || row.idCliente));
  return {
    ...normalizarPedido(row),
    cliente: {
      id: clienteId,
      nombre: [row.cliente?.nombreCliente, row.cliente?.apellidoPatCliente, row.cliente?.apellidoMatCliente]
        .filter(Boolean)
        .join(' '),
      correo: row.cliente?.correoCliente || '',
      foto: row.cliente?.fotoPerfil || null,
    },
  };
}

export interface PedidoSnapshotInput {
  bancoSnapshot?: string | null;
  titularSnapshot?: string | null;
  clabeSnapshot?: string | null;
  numeroCuentaSnapshot?: string | null;
  instruccionesSnapshot?: string | null;
}

export function configuracionTransferenciaPedido(pedido: PedidoSnapshotInput) {
  const tieneSnapshot = [
    pedido.bancoSnapshot,
    pedido.titularSnapshot,
    pedido.clabeSnapshot,
    pedido.numeroCuentaSnapshot,
    pedido.instruccionesSnapshot,
  ].some((valor) => valor !== null && valor !== undefined);
  if (!tieneSnapshot) return null;
  return {
    banco: pedido.bancoSnapshot,
    titular: pedido.titularSnapshot,
    clabe: pedido.clabeSnapshot,
    numeroCuenta: pedido.numeroCuentaSnapshot,
    instrucciones: pedido.instruccionesSnapshot,
  };
}
