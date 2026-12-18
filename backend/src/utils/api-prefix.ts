/**
 * Normaliza el prefijo `/api` que CloudFront antepone en la behavior same-origin
 * `/api/*`. Mantiene compatibilidad dual con el endpoint directo de API Gateway
 * (rutas sin prefijo) durante la transición.
 */
export function quitarPrefijoApi(url: string): string {
  if (!url) return url;
  if (url === '/api') return '/';
  if (url.startsWith('/api/')) return url.slice(4) || '/';
  if (url.startsWith('/api?')) return `/${url.slice(4)}`;
  return url;
}
