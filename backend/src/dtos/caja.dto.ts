import { encodeId, idValido } from '../utils/formatters';

export interface CajaDtoInput {
  idSesionCaja?: number;
  id?: string | number | null;
  idEmp?: number;
  idSuc?: number;
  uuidSesionCaja?: string | null;
  uuid?: string | null;
  fechaHoraApertura?: string | null;
  fechaApertura?: string | null;
  fechaHoraCierre?: string | null;
  fechaCierre?: string | null;
  empleadoNombre?: string;
  empleado?:
    | string
    | {
        nombreEmp?: string;
        apellidoPatEmp?: string | null;
        apellidoMatEmp?: string | null;
      }
    | null;
  sucursal?: { nombreSuc?: string } | null;
  nombreSuc?: string | null;
  fondoInicial?: number | null;
  totalVentas?: number | null;
  totalEfectivo?: number | null;
  totalTarjeta?: number | null;
  totalTransferencia?: number | null;
  totalFiado?: number | null;
  numeroVentas?: number | null;
  totalIngresos?: number | null;
  totalRetiros?: number | null;
  efectivoEsperado?: number | null;
  efectivoContado?: number | null;
  diferencia?: number | null;
  montoReal?: number | null;
  observaciones?: string | null;
  estado?: string;
  descuadres?: Array<{ campo: string; persistido: number; acumulador: number }>;
}

export interface CajaDto {
  id: string | null;
  uuidSesionCaja?: string | null;
  empleadoId?: string | null;
  sucursalId?: string | null;
  fechaHoraApertura?: string | null;
  fechaHoraCierre?: string | null;
  empleado: string;
  nombreSuc: string;
  fondoInicial?: number | null;
  totalVentas?: number | null;
  totalEfectivo?: number | null;
  totalTarjeta?: number | null;
  totalTransferencia?: number | null;
  totalFiado?: number | null;
  numeroVentas?: number | null;
  totalIngresos?: number | null;
  totalRetiros?: number | null;
  efectivoEsperado?: number | null;
  efectivoContado?: number | null;
  diferencia?: number | null;
  montoReal?: number | null;
  observaciones?: string | null;
  estado?: string;
  descuadres?: Array<{ campo: string; persistido: number; acumulador: number }>;
  [key: string]: unknown;
}

export function normalizarCaja(caja: CajaDtoInput | null): CajaDto | null {
  if (!caja) return null;
  const campos = [
    'fondoInicial',
    'totalVentas',
    'totalEfectivo',
    'totalTarjeta',
    'totalTransferencia',
    'totalFiado',
    'totalIngresos',
    'totalRetiros',
    'efectivoEsperado',
    'efectivoContado',
    'diferencia',
  ] as const;
  const idSesion = caja.idSesionCaja ?? idValido(caja.id);
  const resultado: CajaDto = {
    uuidSesionCaja: caja.uuidSesionCaja || caja.uuid || null,
    empleadoId: encodeId(caja.idEmp),
    sucursalId: encodeId(caja.idSuc),
    fechaHoraApertura: caja.fechaHoraApertura || caja.fechaApertura || null,
    fechaHoraCierre: caja.fechaHoraCierre || caja.fechaCierre || null,
    ...caja,
    empleado:
      caja.empleadoNombre ||
      (typeof caja.empleado === 'string'
        ? caja.empleado
        : caja.empleado
          ? [caja.empleado.nombreEmp, caja.empleado.apellidoPatEmp, caja.empleado.apellidoMatEmp]
              .filter(Boolean)
              .join(' ')
          : null) ||
      'Cajero',
    nombreSuc: caja.sucursal?.nombreSuc || caja.nombreSuc || 'Doña paty',
    id: idSesion ? encodeId(idSesion) : null,
  };
  for (const campo of campos) {
    const valor = resultado[campo];
    resultado[campo] = valor === null || valor === undefined ? null : Number(valor);
  }
  resultado.numeroVentas = Number(resultado.numeroVentas) || 0;

  delete resultado.idSesionCaja;
  delete resultado.idEmp;
  delete resultado.idSuc;
  return resultado;
}
