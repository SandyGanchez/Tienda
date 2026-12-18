import { formatearFechaVenta, formatearHoraVenta, encodeId } from '../utils/formatters';
import { aCentavos, deCentavos, multiplicarCentavos, porcentajeMargen } from '../utils/money';

interface ProductoDtoInput {
  nombrePro?: string;
  imagenPro?: string;
  codigoQR?: string;
  skuPro?: string;
}

export interface DetalleVentaDtoInput {
  idPro?: number;
  productoId?: number;
  id?: number | string;
  cantidadDetVenta?: number;
  cantidad?: number;
  precioUnitarioDetVenta?: number;
  precioUnitario?: number;
  subtotalDetVenta?: number;
  subtotal?: number;
  costoUnitario?: number;
  costoPro?: number;
  costo?: number;
  producto?: ProductoDtoInput;
  nombrePro?: string;
  nombre?: string;
  imagenPro?: string;
  imagen?: string;
  codigoQR?: string;
  skuPro?: string;
}

export interface EmpleadoResumenDto {
  nombre?: string;
  nombreEmp?: string;
  apellidoPatEmp?: string | null;
  apellidoMatEmp?: string | null;
}

export interface VentaDtoInput {
  idVenta?: number;
  uuidVenta?: string;
  idSuc?: number;
  idEmp?: number;
  idSesionCaja?: number;
  totalVenta?: number;
  total?: number;
  costoTotal?: number;
  ganancia?: number;
  margenPorcentaje?: number;
  nota?: string | null;
  montoNota?: number | null;
  pagoCon?: number;
  cambio?: number;
  montoRecibido?: number | null;
  metodoPago?: string;
  fechaVenta?: string;
  estadoVenta?: string;
  origen?: string;
  ventaForzada?: boolean;
  idPedido?: number;
  fechaCancelacion?: string | Date | null;
  motivoCancelacion?: string | null;
  items?: DetalleVentaDtoInput[];
  detalles?: DetalleVentaDtoInput[];
  empleado?: EmpleadoResumenDto;
  empleadoNombre?: string | null;
  empleadoCancela?: EmpleadoResumenDto;
  pedidos?: unknown[];
  sucursal?: { nombreSuc?: string };
  nombreSuc?: string | null;
}

export interface DetalleVentaDto {
  id: string | null;
  productoId: string | null;
  nombre: string;
  imagen: string | null;
  codigoQR: string | null;
  sku: string | null;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  costoUnitario: number;
  ganancia: number;
  margenPorcentaje: number;
}

export interface VentaRegistradaDto {
  id: string | null;
  uuid: string | undefined;
  sesionCajaId: string | null;
  fecha: string | null;
  hora: string | null;
  fechaIso: string | null;
  total: number;
  costoTotal: number;
  ganancia: number;
  margenPorcentaje: number;
  nota: string | null;
  montoNota: number | null;
  metodoPago: string | undefined;
  montoRecibido: number | null;
  cambio: number;
  estado: string;
  cajero: { id: string | null; nombre: string | null };
  items: DetalleVentaDto[];
}

export interface VentaListDto {
  id: string | null;
  uuid: string;
  sesionCajaId: string | null;
  fecha: string | null;
  hora: string | null;
  fechaIso: string | null;
  total: number;
  costoTotal: number;
  ganancia: number;
  margenPorcentaje: number;
  nota: string | null;
  montoNota: number | null;
  metodoPago: string;
  estado: string;
  origen: 'ONLINE' | 'POS';
  cajero: string | null;
}

export interface VentaDetalleDto {
  id: string | null;
  uuid: string;
  sesionCajaId: string | null;
  fecha: string | null;
  hora: string | null;
  fechaIso: string | null;
  total: number;
  costoTotal: number;
  ganancia: number;
  margenPorcentaje: number;
  nota: string | null;
  montoNota: number | null;
  metodoPago: string;
  montoRecibido: number | null;
  cambio: number;
  estado: string;
  fechaCancelacion: string | null;
  motivoCancelacion: string | null;
  cajeroCancela: string | null;
  sucursal: string;
  origen: 'ONLINE' | 'POS';
  cajero: { id: string | null; nombre: string | null };
  items: DetalleVentaDto[];
}

function nombreEmpleado(empleado: EmpleadoResumenDto | undefined): string | null {
  if (!empleado) return null;
  const nombre =
    empleado.nombre || [empleado.nombreEmp, empleado.apellidoPatEmp, empleado.apellidoMatEmp].filter(Boolean).join(' ');
  return nombre || null;
}

export const normalizarDetalleVenta = (d: DetalleVentaDtoInput): DetalleVentaDto => {
  const prodId = encodeId(Number(d.idPro || d.productoId || d.id) || 0);
  const cantidad = Number(d.cantidadDetVenta ?? d.cantidad ?? 0);
  const precioUnitario = Number(d.precioUnitarioDetVenta ?? d.precioUnitario ?? 0);
  const subtotal = Number(d.subtotalDetVenta ?? d.subtotal ?? cantidad * precioUnitario);
  const costoUnitario = Number(d.costoUnitario ?? d.costoPro ?? d.costo ?? 0);

  const subtotalCentavos = aCentavos(subtotal) ?? 0;
  const costoTotalCentavos = multiplicarCentavos(aCentavos(costoUnitario) ?? 0, cantidad);
  const gananciaCentavos = subtotalCentavos - costoTotalCentavos;

  return {
    id: prodId,
    productoId: prodId,
    nombre: d.producto?.nombrePro || d.nombrePro || d.nombre || 'Producto',
    imagen: d.producto?.imagenPro || d.imagenPro || d.imagen || null,
    codigoQR: d.producto?.codigoQR || d.codigoQR || null,
    sku: d.producto?.skuPro || d.skuPro || null,
    cantidad,
    precioUnitario,
    subtotal,
    costoUnitario,
    ganancia: deCentavos(gananciaCentavos),
    margenPorcentaje: porcentajeMargen(gananciaCentavos, subtotalCentavos),
  };
};

export const toVentaRegistradaDto = (
  v: VentaDtoInput | null | undefined,
  empleado?: EmpleadoResumenDto,
): VentaRegistradaDto | null => {
  if (!v) return null;
  const ventaId = encodeId(v.idVenta ?? 0);
  return {
    id: ventaId,
    uuid: v.uuidVenta,
    sesionCajaId: encodeId(v.idSesionCaja ?? 0),
    fecha: formatearFechaVenta(v.fechaVenta),
    hora: formatearHoraVenta(v.fechaVenta),
    fechaIso: v.fechaVenta || null,
    total: Number(v.total ?? v.totalVenta ?? 0),
    costoTotal: Number(v.costoTotal ?? 0),
    ganancia: Number(v.ganancia ?? 0),
    margenPorcentaje: Number(v.margenPorcentaje ?? 0),
    nota: v.nota || null,
    montoNota: v.montoNota !== null && v.montoNota !== undefined ? Number(v.montoNota) : null,
    metodoPago: v.metodoPago,
    montoRecibido:
      v.montoRecibido !== null && v.montoRecibido !== undefined
        ? Number(v.montoRecibido)
        : v.pagoCon !== undefined
          ? Number(v.pagoCon)
          : null,
    cambio: Number(v.cambio || 0),
    estado: v.estadoVenta || 'COMPLETADA',
    cajero: {
      id: encodeId(Number(v.idEmp) || 0),
      nombre: empleado ? nombreEmpleado(empleado) : nombreEmpleado(v.empleado),
    },
    items: (v.detalles || v.items || []).map((d) => normalizarDetalleVenta(d)),
  };
};

export const toVentaListDto = (v: VentaDtoInput): VentaListDto | null => {
  if (!v) return null;
  const origen: 'ONLINE' | 'POS' =
    (v.pedidos && v.pedidos.length > 0) || v.origen === 'ONLINE' || v.idPedido ? 'ONLINE' : 'POS';
  const cajeroStr = nombreEmpleado(v.empleado) || v.empleadoNombre || (origen === 'ONLINE' ? 'Pedido Online' : null);

  const ventaId = encodeId(v.idVenta ?? 0);
  return {
    id: ventaId,
    uuid: v.uuidVenta || `venta-${v.idVenta}`,
    sesionCajaId: v.idSesionCaja ? encodeId(v.idSesionCaja) : null,
    fecha: formatearFechaVenta(v.fechaVenta),
    hora: formatearHoraVenta(v.fechaVenta),
    fechaIso: v.fechaVenta || null,
    total: Number(v.total ?? v.totalVenta ?? 0),
    costoTotal: Number(v.costoTotal ?? 0),
    ganancia: Number(v.ganancia ?? 0),
    margenPorcentaje: Number(v.margenPorcentaje ?? 0),
    nota: v.nota || null,
    montoNota: v.montoNota !== null && v.montoNota !== undefined ? Number(v.montoNota) : null,
    metodoPago: v.metodoPago || 'EFECTIVO',
    estado: v.estadoVenta || 'COMPLETADA',
    origen,
    cajero: cajeroStr,
  };
};

export const toVentaDetalleDto = (v: VentaDtoInput | null): VentaDetalleDto | null => {
  if (!v) return null;

  const origen: 'ONLINE' | 'POS' =
    (v.pedidos && v.pedidos.length > 0) || v.origen === 'ONLINE' || v.idPedido ? 'ONLINE' : 'POS';
  const cajeroStr = nombreEmpleado(v.empleado) || v.empleadoNombre || (origen === 'ONLINE' ? 'Pedido Online' : null);
  const canceladorStr = nombreEmpleado(v.empleadoCancela);

  const ventaId = encodeId(v.idVenta ?? 0);
  const fechaCancelacion =
    v.fechaCancelacion instanceof Date ? v.fechaCancelacion.toISOString() : v.fechaCancelacion || null;
  return {
    id: ventaId,
    uuid: v.uuidVenta || `venta-${v.idVenta}`,
    sesionCajaId: v.idSesionCaja ? encodeId(v.idSesionCaja) : null,
    fecha: formatearFechaVenta(v.fechaVenta),
    hora: formatearHoraVenta(v.fechaVenta),
    fechaIso: v.fechaVenta || null,
    total: Number(v.total ?? v.totalVenta ?? 0),
    costoTotal: Number(v.costoTotal ?? 0),
    ganancia: Number(v.ganancia ?? 0),
    margenPorcentaje: Number(v.margenPorcentaje ?? 0),
    nota: v.nota || null,
    montoNota: v.montoNota !== null && v.montoNota !== undefined ? Number(v.montoNota) : null,
    metodoPago: v.metodoPago || 'EFECTIVO',
    montoRecibido:
      v.montoRecibido !== null && v.montoRecibido !== undefined
        ? Number(v.montoRecibido)
        : v.pagoCon !== undefined
          ? Number(v.pagoCon)
          : null,
    cambio: Number(v.cambio || 0),
    estado: v.estadoVenta || 'COMPLETADA',
    fechaCancelacion,
    motivoCancelacion: v.motivoCancelacion || null,
    cajeroCancela: canceladorStr,
    sucursal: v.sucursal?.nombreSuc || v.nombreSuc || 'Doña paty',
    origen,
    cajero: { id: encodeId(Number(v.idEmp) || 0), nombre: cajeroStr },
    items: (v.detalles || v.items || []).map((d) => normalizarDetalleVenta(d)),
  };
};
