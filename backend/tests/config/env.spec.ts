import { cargarEnv } from '../../src/config/env';

const ENV_VALIDO: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  PORT: '3000',
  CLIENT_URL: 'https://test.example.com',
  DEFAULT_SUCURSAL_ID: '1',
  JWT_SECRET: 'test-jwt-secret-solo-para-pruebas-unitarias-1234567890',
  HASHIDS_SALT: 'test-hashids-salt-solo-pruebas',
  AWS_REGION: 'us-east-1',
  AWS_BUCKET_NAME: 'tienda-test-bucket',
  UPLOADS_CDN_URL: 'https://cdn.test.example.com/',
  DYNAMODB_TABLE: 'tienda-test-table',
  GOOGLE_CLIENT_ID: 'test-google-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
};

describe('cargarEnv (fail-fast)', () => {
  it('carga configuración válida y normaliza UPLOADS_CDN_URL', () => {
    const env = cargarEnv(ENV_VALIDO);
    expect(env.UPLOADS_CDN_URL).toBe('https://cdn.test.example.com');
    expect(env.DYNAMODB_TABLE).toBe('tienda-test-table');
    expect(env.PORT).toBe(3000);
  });

  it.each([
    'CLIENT_URL',
    'DEFAULT_SUCURSAL_ID',
    'JWT_SECRET',
    'HASHIDS_SALT',
    'AWS_REGION',
    'AWS_BUCKET_NAME',
    'UPLOADS_CDN_URL',
    'DYNAMODB_TABLE',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ])('falla si falta la variable requerida %s', (variable) => {
    const source: NodeJS.ProcessEnv = { ...ENV_VALIDO };
    delete source[variable];
    expect(() => cargarEnv(source)).toThrow(`Variable de entorno requerida: ${variable}`);
  });

  it('rechaza secretos por defecto antiguos del repositorio', () => {
    const jwtAntiguo = ['tienda', 'secret', 'jwt', 'key', '2026', 'production'].join('-');
    const hashidsAntiguo = ['Tienda', 'Hashids', 'Salt', 'Secret', '2026'].join('');
    expect(() => cargarEnv({ ...ENV_VALIDO, JWT_SECRET: jwtAntiguo })).toThrow('JWT_SECRET');
    expect(() => cargarEnv({ ...ENV_VALIDO, HASHIDS_SALT: hashidsAntiguo })).toThrow('HASHIDS_SALT');
  });

  it('exige longitudes mínimas en producción', () => {
    expect(() =>
      cargarEnv({ ...ENV_VALIDO, NODE_ENV: 'production', JWT_SECRET: 'corto-no-seguro-para-produccion' }),
    ).toThrow('al menos 32');
    expect(() => cargarEnv({ ...ENV_VALIDO, NODE_ENV: 'production', HASHIDS_SALT: 'salt-corto' })).toThrow(
      'al menos 16',
    );
  });

  it('valida URL de CDN, CLIENT_URL y PORT', () => {
    expect(() => cargarEnv({ ...ENV_VALIDO, UPLOADS_CDN_URL: 'http://cdn.test.example.com' })).toThrow(
      'UPLOADS_CDN_URL',
    );
    expect(() => cargarEnv({ ...ENV_VALIDO, UPLOADS_CDN_URL: 'https://cdn.test.example.com/ruta' })).toThrow(
      'UPLOADS_CDN_URL',
    );
    expect(() => cargarEnv({ ...ENV_VALIDO, CLIENT_URL: 'no-es-url' })).toThrow('CLIENT_URL');
    expect(() => cargarEnv({ ...ENV_VALIDO, PORT: '99999' })).toThrow('PORT');
  });

  it('rechaza CLIENT_URL de desarrollo, wildcard o HTTP en producción', () => {
    for (const clientUrl of [
      'http://localhost:4200',
      'https://localhost',
      'http://127.0.0.1:4200',
      'http://192.168.1.4:4200',
      'https://*.cloudfront.net',
      'http://tienda.example.com',
      'https://user:pass@tienda.example.com',
      'https://tienda.example.com/ruta',
    ]) {
      expect(() => cargarEnv({ ...ENV_VALIDO, NODE_ENV: 'production', CLIENT_URL: clientUrl })).toThrow('CLIENT_URL');
    }
    expect(
      cargarEnv({ ...ENV_VALIDO, NODE_ENV: 'production', CLIENT_URL: 'https://d1a6rub2w65qdc.cloudfront.net' })
        .CLIENT_URL,
    ).toBe('https://d1a6rub2w65qdc.cloudfront.net');
    expect(
      cargarEnv({
        ...ENV_VALIDO,
        NODE_ENV: 'production',
        CLIENT_URL: 'https://d1a6rub2w65qdc.cloudfront.net,https://app.donapaty.local',
      }).CLIENT_URL,
    ).toBe('https://d1a6rub2w65qdc.cloudfront.net,https://app.donapaty.local');
  });

  it('valida DEFAULT_SUCURSAL_ID como entero positivo', () => {
    expect(cargarEnv({ ...ENV_VALIDO, DEFAULT_SUCURSAL_ID: '2' }).DEFAULT_SUCURSAL_ID).toBe(2);
    expect(() => cargarEnv({ ...ENV_VALIDO, DEFAULT_SUCURSAL_ID: '0' })).toThrow('DEFAULT_SUCURSAL_ID');
    expect(() => cargarEnv({ ...ENV_VALIDO, DEFAULT_SUCURSAL_ID: 'abc' })).toThrow('DEFAULT_SUCURSAL_ID');
    expect(() => cargarEnv({ ...ENV_VALIDO, DEFAULT_SUCURSAL_ID: '1.5' })).toThrow('DEFAULT_SUCURSAL_ID');
  });
});
