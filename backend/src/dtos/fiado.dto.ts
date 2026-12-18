import { encodeId } from '../utils/formatters';

export interface ClienteDeudorDtoInput {
  idCliente?: number;
  nombreCliente?: string;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
  correoCliente?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  notas?: string | null;
  saldoDeudor?: number;
  limiteCredito?: number | null;
  ultimoAbono?: string | null;
  ultimoCargo?: string | null;
  estadoCliente?: boolean;
}

export interface MovimientoCuentaDtoInput {
  idMov?: number;
  uuidMov?: string | null;
  idCliente?: number;
  clienteNombre?: string;
  tipo?: string;
  monto?: number;
  saldoAnterior?: number;
  saldoNuevo?: number;
  idVenta?: number | null;
  idSesionCaja?: number | null;
  concepto?: string;
  metodoPago?: string | null;
  idEmp?: number;
  empleadoNombre?: string;
  fechaHora?: string;
  fecha?: string;
  createdAt?: string;
}

export interface ClienteDeudorDto {
  id: string | null;
  idCliente: number | undefined;
  nombreCompleto: string;
  nombre: string | undefined;
  apellidoPat: string;
  apellidoMat: string;
  correo: string | null;
  telefono: string | null;
  direccion: string | null;
  notas: string | null;
  saldoDeudor: number;
  limiteCredito: number | null;
  ultimoAbono: string | null;
  ultimoCargo: string | null;
  estadoCliente: boolean;
}

export interface MovimientoCuentaDto {
  id: string | null;
  idMov: number | undefined;
  uuidMov: string | null;
  clienteId: string | null;
  idCliente: number | undefined;
  clienteNombre: string;
  tipo: string | undefined;
  monto: number;
  saldoAnterior: number;
  saldoNuevo: number;
  idVenta: string | null;
  folioVenta: number | null;
  idSesionCaja: string | null;
  concepto: string;
  metodoPago: string | null;
  empleadoId: string | null;
  empleadoNombre: string;
  fechaHora: string;
  fecha: string;
  createdAt: string | undefined;
}

export function normalizarClienteDeudor(c: ClienteDeudorDtoInput | null): ClienteDeudorDto | null {
  if (!c) return null;

  return {
    id: encodeId(c.idCliente),
    idCliente: c.idCliente,
    nombreCompleto: [c.nombreCliente, c.apellidoPatCliente, c.apellidoMatCliente].filter(Boolean).join(' '),
    nombre: c.nombreCliente,
    apellidoPat: c.apellidoPatCliente || '',
    apellidoMat: c.apellidoMatCliente || '',
    correo: c.correoCliente || null,
    telefono: c.telefono || null,
    direccion: c.direccion || null,
    notas: c.notas || null,
    saldoDeudor: Number(c.saldoDeudor || 0),
    limiteCredito: c.limiteCredito !== undefined && c.limiteCredito !== null ? Number(c.limiteCredito) : null,
    ultimoAbono: c.ultimoAbono || null,
    ultimoCargo: c.ultimoCargo || null,
    estadoCliente: c.estadoCliente !== false,
  };
}

export function normalizarClientesDeudores(lista: ClienteDeudorDtoInput[]): ClienteDeudorDto[] {
  return (lista || []).map(normalizarClienteDeudor).filter((cliente): cliente is ClienteDeudorDto => cliente !== null);
}

export function normalizarMovimientoCuenta(m: MovimientoCuentaDtoInput | null): MovimientoCuentaDto | null {
  if (!m) return null;

  return {
    id: encodeId(m.idMov),
    idMov: m.idMov,
    uuidMov: m.uuidMov || null,
    clienteId: encodeId(m.idCliente),
    idCliente: m.idCliente,
    clienteNombre: m.clienteNombre || 'Cliente',
    tipo: m.tipo,
    monto: Number(m.monto || 0),
    saldoAnterior: Number(m.saldoAnterior || 0),
    saldoNuevo: Number(m.saldoNuevo || 0),
    idVenta: m.idVenta ? encodeId(m.idVenta) : null,
    folioVenta: m.idVenta || null,
    idSesionCaja: m.idSesionCaja ? encodeId(m.idSesionCaja) : null,
    concepto: m.concepto || '',
    metodoPago: m.metodoPago || null,
    empleadoId: m.idEmp ? encodeId(m.idEmp) : null,
    empleadoNombre: m.empleadoNombre || 'Cajero',
    fechaHora: m.fechaHora || m.createdAt || new Date().toISOString(),
    fecha: m.fecha || (m.fechaHora ? m.fechaHora.slice(0, 10) : new Date().toISOString().slice(0, 10)),
    createdAt: m.createdAt,
  };
}

export function normalizarMovimientosCuenta(lista: MovimientoCuentaDtoInput[]): MovimientoCuentaDto[] {
  return (lista || [])
    .map(normalizarMovimientoCuenta)
    .filter((movimiento): movimiento is MovimientoCuentaDto => movimiento !== null);
}
