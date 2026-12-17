export interface CorsRuntimeConfig {
  readonly nodeEnv: string;
  readonly clientUrl: string;
}

const ORIGENES_DEV_EXACTOS = [
  'http://localhost',
  'https://localhost',
  'http://localhost:4200',
  'http://localhost:8100',
  'http://localhost:8101',
];

const ORIGEN_DEV_REGEX = /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3})(:\d+)?$/;

function normalizarOrigen(origen: string): { origen: string; hostname: string } | null {
  const limpio = origen.trim().replace(/\/+$/, '');
  if (!limpio) return null;
  try {
    const parsed = new URL(limpio);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return { origen: parsed.origin, hostname: parsed.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

function esHostExclusivoDesarrollo(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)
  );
}

/**
 * En producción solo se permiten orígenes HTTPS exactos configurados en
 * CLIENT_URL: sin localhost, sin rangos 192.168.*, sin wildcards y sin
 * `*.cloudfront.net` comodín (el dominio exacto de CloudFront sí se permite).
 * Los orígenes de desarrollo solo se aceptan fuera de producción.
 */
export function crearOrigenesPermitidos(config: CorsRuntimeConfig): Set<string> {
  const permitidos = new Set<string>();
  const esProduccion = config.nodeEnv === 'production';

  for (const item of config.clientUrl.split(',')) {
    const normalizado = normalizarOrigen(item);
    if (!normalizado) continue;
    if (esProduccion) {
      if (!normalizado.origen.startsWith('https://')) continue;
      if (normalizado.origen.includes('*')) continue;
      if (esHostExclusivoDesarrollo(normalizado.hostname)) continue;
    }
    permitidos.add(normalizado.origen);
  }

  if (!esProduccion) {
    for (const origen of ORIGENES_DEV_EXACTOS) {
      const normalizado = normalizarOrigen(origen);
      if (normalizado) permitidos.add(normalizado.origen);
    }
  }

  return permitidos;
}

export function esOrigenPermitido(
  origen: string | undefined,
  config: CorsRuntimeConfig,
  permitidos: ReadonlySet<string> = crearOrigenesPermitidos(config),
): boolean {
  if (!origen) return true;
  if (config.nodeEnv !== 'production' && origen === 'capacitor://localhost') return true;
  const normalizado = normalizarOrigen(origen);
  if (!normalizado) return false;
  if (permitidos.has(normalizado.origen)) return true;
  if (config.nodeEnv !== 'production' && ORIGEN_DEV_REGEX.test(origen)) return true;
  return false;
}

export function crearValidadorCors(config: CorsRuntimeConfig): (origen: string | undefined) => boolean {
  const permitidos = crearOrigenesPermitidos(config);
  return (origen) => esOrigenPermitido(origen, config, permitidos);
}
