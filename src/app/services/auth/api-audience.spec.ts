import { resolverAudienciaApi } from './api-audience';

describe('resolverAudienciaApi', () => {
  const base = 'https://api.tienda.test';

  it('clasifica rutas públicas de login sin adjuntar token', () => {
    expect(resolverAudienciaApi(`${base}/auth/login`, base)).toBe('publico');
    expect(resolverAudienciaApi(`${base}/auth/google`, base)).toBe('publico');
    expect(resolverAudienciaApi(`${base}/auth/google/cliente`, base)).toBe('publico');
    expect(resolverAudienciaApi(`${base}/public/productos`, base)).toBe('publico');
  });

  it('separa correctamente audiencia empleado y cliente', () => {
    expect(resolverAudienciaApi(`${base}/auth/me`, base)).toBe('empleado');
    expect(resolverAudienciaApi(`${base}/caja/estado`, base)).toBe('empleado');
    expect(resolverAudienciaApi('/productos/qr/123', base)).toBe('empleado');
    expect(resolverAudienciaApi(`${base}/auth/cliente/me`, base)).toBe('cliente');
    expect(resolverAudienciaApi(`${base}/cliente/pedidos/1`, base)).toBe('cliente');
    expect(resolverAudienciaApi(`${base}/notificaciones/token`, base)).toBe('notificaciones');
  });

  it('marca como externas las URLs de otros orígenes (S3, otros hosts)', () => {
    expect(resolverAudienciaApi('https://bucket.s3.amazonaws.com/productos/a.jpg', base)).toBe('externo');
    expect(resolverAudienciaApi('https://otro.origen.test/auth/me', base)).toBe('externo');
  });

  it('soporta API_BASE_URL con prefijo de ruta', () => {
    const baseConRuta = 'https://cdn.tienda.test/api';
    expect(resolverAudienciaApi(`${baseConRuta}/auth/login`, baseConRuta)).toBe('publico');
    expect(resolverAudienciaApi(`${baseConRuta}/auth/cliente/me`, baseConRuta)).toBe('cliente');
    expect(resolverAudienciaApi(`${baseConRuta}/ventas`, baseConRuta)).toBe('empleado');
  });

  it('soporta base relativa /api del same-origin de CloudFront', () => {
    const baseRelativa = '/api';
    expect(resolverAudienciaApi('/api/auth/login', baseRelativa)).toBe('publico');
    expect(resolverAudienciaApi('/api/auth/google/cliente', baseRelativa)).toBe('publico');
    expect(resolverAudienciaApi('/api/public/productos', baseRelativa)).toBe('publico');
    expect(resolverAudienciaApi('/api/auth/me', baseRelativa)).toBe('empleado');
    expect(resolverAudienciaApi('/api/ventas?fecha=1', baseRelativa)).toBe('empleado');
    expect(resolverAudienciaApi('/api/cliente/pedidos', baseRelativa)).toBe('cliente');
    expect(resolverAudienciaApi('/api/notificaciones/token', baseRelativa)).toBe('notificaciones');
    expect(resolverAudienciaApi('/api/health', baseRelativa)).toBe('publico');
    expect(resolverAudienciaApi('/otro-origen/auth/me', baseRelativa)).toBe('empleado');
  });
});
