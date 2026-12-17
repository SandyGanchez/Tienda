import { quitarPrefijoApi } from '../../src/utils/api-prefix';

describe('quitarPrefijoApi', () => {
  it('quita una sola vez el prefijo /api de rutas y conserva query string', () => {
    expect(quitarPrefijoApi('/api/health')).toBe('/health');
    expect(quitarPrefijoApi('/api/auth/login?x=1')).toBe('/auth/login?x=1');
    expect(quitarPrefijoApi('/api/cliente/pedidos/1')).toBe('/cliente/pedidos/1');
    expect(quitarPrefijoApi('/api')).toBe('/');
    expect(quitarPrefijoApi('/api?x=1')).toBe('/?x=1');
  });

  it('mantiene compatibilidad con rutas directas sin prefijo', () => {
    expect(quitarPrefijoApi('/health')).toBe('/health');
    expect(quitarPrefijoApi('/api-docs')).toBe('/api-docs');
    expect(quitarPrefijoApi('/apix/health')).toBe('/apix/health');
    expect(quitarPrefijoApi('')).toBe('');
  });

  it('no permite confundir /api con otro segmento del path', () => {
    expect(quitarPrefijoApi('/otro/api/health')).toBe('/otro/api/health');
    expect(quitarPrefijoApi('/api/api/health')).toBe('/api/health');
  });
});
