export type LogLevel = 'info' | 'warn' | 'error';

const CLAVES_SENSIBLES = /token|password|contrasena|authorization|secret|credential|cookie|session|apikey/i;

function sanitizarValor(valor: unknown, profundidad = 0): unknown {
  if (valor === null || valor === undefined) return valor;
  if (typeof valor === 'string') return valor.length > 500 ? `${valor.slice(0, 500)}…` : valor;
  if (typeof valor === 'number' || typeof valor === 'boolean') return valor;
  if (valor instanceof Error) {
    return { name: valor.name, message: valor.message };
  }
  if (profundidad >= 2) return '[objeto]';
  if (Array.isArray(valor)) {
    return valor.slice(0, 20).map((item) => sanitizarValor(item, profundidad + 1));
  }
  if (typeof valor === 'object') {
    const limpio: Record<string, unknown> = {};
    for (const [clave, contenido] of Object.entries(valor as Record<string, unknown>)) {
      if (CLAVES_SENSIBLES.test(clave)) {
        limpio[clave] = '[redactado]';
      } else {
        limpio[clave] = sanitizarValor(contenido, profundidad + 1);
      }
    }
    return limpio;
  }
  return String(valor);
}

export function sanitizarContexto(contexto: Record<string, unknown> = {}): Record<string, unknown> {
  return sanitizarValor(contexto, 0) as Record<string, unknown>;
}

/**
 * Log estructurado en una sola línea JSON, sin tokens ni credenciales.
 */
export function logJson(nivel: LogLevel, mensaje: string, contexto: Record<string, unknown> = {}): void {
  const entrada = {
    timestamp: new Date().toISOString(),
    level: nivel,
    message: mensaje,
    ...sanitizarContexto(contexto),
  };
  const linea = JSON.stringify(entrada);
  if (nivel === 'error') console.error(linea);
  else if (nivel === 'warn') console.warn(linea);
  else console.log(linea);
}

export function logInfo(mensaje: string, contexto?: Record<string, unknown>): void {
  logJson('info', mensaje, contexto);
}

export function logWarn(mensaje: string, contexto?: Record<string, unknown>): void {
  logJson('warn', mensaje, contexto);
}

export function logError(mensaje: string, contexto?: Record<string, unknown>): void {
  logJson('error', mensaje, contexto);
}
