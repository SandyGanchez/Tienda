import { crearOrigenesPermitidos, crearValidadorCors } from '../../src/config/cors';

describe('CORS por entorno', () => {
  const prod = { nodeEnv: 'production', clientUrl: 'https://d1a6rub2w65qdc.cloudfront.net' };

  it('en producción solo permite el origen exacto de CLIENT_URL', () => {
    const validador = crearValidadorCors(prod);
    expect(validador(undefined)).toBe(true);
    expect(validador('https://d1a6rub2w65qdc.cloudfront.net')).toBe(true);
    expect(validador('https://d1a6rub2w65qdc.cloudfront.net:443')).toBe(true);
    expect(validador('https://evil.cloudfront.net')).toBe(false);
    expect(validador('https://d1a6rub2w65qdc.cloudfront.net.evil.com')).toBe(false);
    expect(validador('http://localhost:4200')).toBe(false);
    expect(validador('http://localhost')).toBe(false);
    expect(validador('capacitor://localhost')).toBe(false);
    expect(validador('http://192.168.1.4:4200')).toBe(false);
    expect(validador('https://192.168.1.4')).toBe(false);
  });

  it('en producción ignora orígenes de desarrollo, wildcards o HTTP aunque estén en CLIENT_URL', () => {
    const permitidos = crearOrigenesPermitidos({
      nodeEnv: 'production',
      clientUrl: [
        'https://d1a6rub2w65qdc.cloudfront.net',
        'http://localhost:4200',
        'http://192.168.1.4:4200',
        'https://*.cloudfront.net',
        'http://tienda.example.com',
      ].join(','),
    });
    expect([...permitidos]).toEqual(['https://d1a6rub2w65qdc.cloudfront.net']);
  });

  it('acepta múltiples orígenes exactos separados por coma en producción', () => {
    const validador = crearValidadorCors({
      nodeEnv: 'production',
      clientUrl: 'https://tienda.example.com, https://admin.example.com/',
    });
    expect(validador('https://tienda.example.com')).toBe(true);
    expect(validador('https://admin.example.com')).toBe(true);
    expect(validador('https://otro.example.com')).toBe(false);
  });

  it('en producción permite el origen nativo exacto de Capacitor y rechaza otros', () => {
    const validador = crearValidadorCors({
      nodeEnv: 'production',
      clientUrl: 'https://d1a6rub2w65qdc.cloudfront.net,https://app.donapaty.local',
    });
    expect(validador('https://d1a6rub2w65qdc.cloudfront.net')).toBe(true);
    expect(validador('https://app.donapaty.local')).toBe(true);
    expect(validador('https://app.donapaty.local.evil.com')).toBe(false);
    expect(validador('https://localhost')).toBe(false);
    expect(validador('http://app.donapaty.local')).toBe(false);
  });

  it('en desarrollo/tests mantiene localhost, LAN y capacitor sin wildcard CloudFront', () => {
    const validador = crearValidadorCors({
      nodeEnv: 'test',
      clientUrl: 'https://test.example.com',
    });
    expect(validador('https://test.example.com')).toBe(true);
    expect(validador('http://localhost:4200')).toBe(true);
    expect(validador('http://localhost:8100')).toBe(true);
    expect(validador('http://127.0.0.1:4200')).toBe(true);
    expect(validador('http://192.168.1.4:4200')).toBe(true);
    expect(validador('capacitor://localhost')).toBe(true);
    expect(validador('https://evil.cloudfront.net')).toBe(false);
    expect(validador('not-a-url')).toBe(false);
  });
});
