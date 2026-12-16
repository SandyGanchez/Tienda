import {
  AuthSession,
  AuthSessionOffline,
  AuthSessionOnline,
  EmpleadoSesion,
  esRolValido,
  OFFLINE_SESSION_TTL_MS,
} from '../../models/auth';
import { ClienteAuthSession, ClienteSesion } from '../../models/cliente-auth';

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function tokenValido(valor: unknown): valor is string {
  return typeof valor === 'string' && valor.length > 0 && !valor.startsWith('offline-token-');
}

function normalizarEmpleado(raw: unknown): EmpleadoSesion | null {
  if (!esObjeto(raw)) return null;
  if (!esRolValido(raw['cargo'])) return null;
  if (typeof raw['nombre'] !== 'string' && typeof raw['nombreEmp'] !== 'string') return null;
  if (raw['idEmp'] === undefined && raw['id'] === undefined) return null;

  const empleado = raw as unknown as EmpleadoSesion;
  return {
    ...empleado,
    id: typeof empleado.id === 'string' && empleado.id ? empleado.id : String(empleado.idEmp ?? ''),
    cargo: raw['cargo'],
  };
}

/**
 * Normaliza y valida una sesión de empleado almacenada o proveniente del backend.
 * - Migra sesiones legacy `{ token, empleado }` a `{ modo: 'online', token, empleado }`.
 * - Descarta cualquier sesión offline con token falso `offline-token-*`.
 * - Descarta sesiones caducadas o con rol no autorizado.
 */
export function normalizarSesionEmpleado(raw: unknown, ahoraMs: number = Date.now()): AuthSession | null {
  if (!esObjeto(raw)) return null;
  const empleado = normalizarEmpleado(raw['empleado']);
  if (!empleado) return null;

  if (raw['modo'] === 'offline') {
    if (typeof raw['expiraEn'] !== 'string') return null;
    const expiraMs = Date.parse(raw['expiraEn']);
    if (!Number.isFinite(expiraMs) || expiraMs <= ahoraMs) return null;
    return { modo: 'offline', empleado, expiraEn: new Date(expiraMs).toISOString() };
  }

  if (raw['modo'] === 'online') {
    if (!tokenValido(raw['token'])) return null;
    return { modo: 'online', token: raw['token'], empleado };
  }

  // Formato legacy sin `modo`: solo se acepta si es un JWT real (nunca offline-token-*).
  if (tokenValido(raw['token'])) {
    return { modo: 'online', token: raw['token'], empleado };
  }

  return null;
}

export function normalizarRespuestaEmpleado(raw: unknown): AuthSessionOnline | null {
  if (!esObjeto(raw) || !tokenValido(raw['token'])) return null;
  const empleado = normalizarEmpleado(raw['empleado']);
  if (!empleado) return null;
  return { modo: 'online', token: raw['token'], empleado };
}

export function esSesionOfflineVigente(sesion: AuthSessionOffline, ahoraMs: number = Date.now()): boolean {
  const expiraMs = Date.parse(sesion.expiraEn);
  return Number.isFinite(expiraMs) && expiraMs > ahoraMs;
}

export function crearSesionOffline(
  empleado: EmpleadoSesion,
  ahoraMs: number = Date.now(),
  ttlMs: number = OFFLINE_SESSION_TTL_MS,
): AuthSessionOffline {
  return {
    modo: 'offline',
    empleado,
    expiraEn: new Date(ahoraMs + ttlMs).toISOString(),
  };
}

function normalizarCliente(raw: unknown): ClienteSesion | null {
  if (!esObjeto(raw)) return null;
  if (typeof raw['nombre'] !== 'string' || typeof raw['correo'] !== 'string') return null;
  return raw as unknown as ClienteSesion;
}

export function normalizarSesionCliente(raw: unknown): ClienteAuthSession | null {
  if (!esObjeto(raw)) return null;
  if (!tokenValido(raw['token'])) return null;
  const cliente = normalizarCliente(raw['cliente']);
  if (!cliente) return null;
  return { modo: 'online', token: raw['token'], cliente };
}
