import { env } from './env';

/**
 * Configuración tipada de sucursal única.
 * El valor se valida una sola vez al cargar el entorno y se comparte en todo el backend.
 */
export const SUCURSAL_POR_DEFECTO: number = env.DEFAULT_SUCURSAL_ID;

export function normalizarIdSucursal(valor: unknown): number | null {
  if (typeof valor === 'number') {
    return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
  }
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim();
  if (!/^\d+$/.test(limpio)) return null;
  const numero = Number(limpio);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : null;
}

export function esIdSucursalValido(valor: unknown): valor is number {
  return normalizarIdSucursal(valor) !== null;
}

/**
 * Obtiene la sucursal de una sesión/registro. Si el registro histórico no trae
 * una sucursal válida, usa la sucursal única configurada por entorno.
 */
export function idSucursalSesion(valor: unknown): number {
  return normalizarIdSucursal(valor) ?? SUCURSAL_POR_DEFECTO;
}
