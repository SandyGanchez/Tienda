export type AudienciaApi = 'empleado' | 'cliente' | 'notificaciones' | 'publico' | 'externo';

const RUTAS_PUBLICAS = ['/auth/login', '/auth/google', '/auth/google/cliente', '/public/', '/health'];

/**
 * Clasifica una petición HTTP para decidir qué sesión (empleado o cliente) puede
 * adjuntar su Bearer token. Nunca permite cruzar audiencias ni usar tokens offline.
 */
export function resolverAudienciaApi(url: string, apiBaseUrl: string): AudienciaApi {
  const esUrlAbsoluta = /^https?:\/\//i.test(url);
  const esApiLocal = url.startsWith(apiBaseUrl) || (!esUrlAbsoluta && url.startsWith('/'));
  if (!esApiLocal) return 'externo';

  let path = url;
  const baseLimpia = apiBaseUrl.replace(/\/+$/, '');
  if (esUrlAbsoluta) {
    try {
      const base = new URL(apiBaseUrl);
      const parsed = new URL(url);
      if (parsed.origin !== base.origin) return 'externo';
      const basePath = base.pathname.replace(/\/+$/, '');
      path = parsed.pathname;
      if (basePath && path.startsWith(basePath)) {
        path = path.slice(basePath.length) || '/';
      }
    } catch {
      return 'externo';
    }
  } else if (!url.startsWith('/')) {
    try {
      path = new URL(url, 'https://local.invalid/').pathname;
    } catch {
      return 'externo';
    }
  } else if (
    baseLimpia.startsWith('/') &&
    (url === baseLimpia || url.startsWith(`${baseLimpia}/`) || url.startsWith(`${baseLimpia}?`))
  ) {
    path = url.slice(baseLimpia.length) || '/';
  }

  const pathLimpio = path.split('?')[0].split('#')[0];
  if (
    RUTAS_PUBLICAS.some((ruta) => pathLimpio === ruta || pathLimpio.startsWith(ruta.endsWith('/') ? ruta : `${ruta}/`))
  ) {
    return 'publico';
  }
  if (pathLimpio.startsWith('/auth/cliente/') || pathLimpio === '/cliente' || pathLimpio.startsWith('/cliente/')) {
    return 'cliente';
  }
  if (pathLimpio === '/notificaciones' || pathLimpio.startsWith('/notificaciones/')) {
    return 'notificaciones';
  }
  return 'empleado';
}
