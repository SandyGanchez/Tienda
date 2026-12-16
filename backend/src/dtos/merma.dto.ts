import { encodeId } from '../utils/formatters';

export interface MermaDtoInput {
  idMerma?: number;
  uuidMerma?: string | null;
  idSuc?: number;
  idEmp?: number;
  empleadoNombre?: string;
  idPro?: number;
  productoNombre?: string;
  codigoQR?: string | null;
  cantidad?: number;
  tipo?: string;
  motivo?: string;
  costoUnitario?: number;
  costoTotal?: number;
  precioVentaUnitario?: number;
  idProv?: number | null;
  proveedorNombre?: string | null;
  estado?: string;
  fecha?: string;
  fechaHora?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MermaDto {
  id: string | null;
  uuidMerma: string | null;
  idMerma: number | undefined;
  sucursalId: string | null;
  idSuc: number | undefined;
  empleadoId: string | null;
  empleadoNombre: string;
  productoId: string | null;
  idPro: number | undefined;
  productoNombre: string;
  codigoQR: string | null;
  cantidad: number;
  tipo: string;
  motivo: string;
  costoUnitario: number;
  costoTotal: number;
  precioVentaUnitario: number;
  proveedorId: string | null;
  proveedorNombre: string | null;
  estado: string;
  fecha: string;
  fechaHora: string;
  createdAt: string | undefined;
  updatedAt: string | undefined;
}

export function normalizarMerma(m: MermaDtoInput | null): MermaDto | null {
  if (!m) return null;

  return {
    id: encodeId(m.idMerma),
    uuidMerma: m.uuidMerma || null,
    idMerma: m.idMerma,
    sucursalId: encodeId(m.idSuc),
    idSuc: m.idSuc,
    empleadoId: encodeId(m.idEmp),
    empleadoNombre: m.empleadoNombre || 'Empleado',
    productoId: encodeId(m.idPro),
    idPro: m.idPro,
    productoNombre: m.productoNombre || 'Producto',
    codigoQR: m.codigoQR || null,
    cantidad: Number(m.cantidad || 0),
    tipo: m.tipo || 'OTRO',
    motivo: m.motivo || '',
    costoUnitario: Number(m.costoUnitario || 0),
    costoTotal: Number(m.costoTotal || 0),
    precioVentaUnitario: Number(m.precioVentaUnitario || 0),
    proveedorId: m.idProv ? encodeId(m.idProv) : null,
    proveedorNombre: m.proveedorNombre || null,
    estado: m.estado || 'APLICADO',
    fecha: m.fecha || (m.createdAt ? m.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10)),
    fechaHora: m.fechaHora || m.createdAt || new Date().toISOString(),
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

export function normalizarMermas(lista: MermaDtoInput[]): MermaDto[] {
  return (lista || []).map(normalizarMerma).filter((merma): merma is MermaDto => merma !== null);
}
