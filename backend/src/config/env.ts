import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(__dirname, '../../.env'), quiet: true });

// Huellas SHA-256 de los valores por defecto antiguos que estuvieron activos en el repo.
const HUELLA_ANTIGUA_JWT = '47712ae45cc12333bc2f7fc37442fc95e42bde1056b8ff0060429662f71810a1';
const HUELLA_ANTIGUA_SALT = 'd907f438b288cd2301592f7993d30dccd7c313e9a46674c21a8553383d0788ae';

function huellaSha256(valor: string): string {
  return crypto.createHash('sha256').update(valor, 'utf8').digest('hex');
}

export interface EnvConfig {
  NODE_ENV: string;
  PORT: number;
  JWT_SECRET: string;
  HASHIDS_SALT: string;
  CLIENT_URL: string;

  AWS_REGION: string;
  DEFAULT_SUCURSAL_ID: number;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  AWS_SESSION_TOKEN?: string;
  AWS_BUCKET_NAME: string;
  UPLOADS_CDN_URL: string;

  DYNAMODB_TABLE: string;
  DYNAMODB_ENDPOINT?: string;
  DYNAMODB_ACCESS_KEY_ID?: string;
  DYNAMODB_SECRET_ACCESS_KEY?: string;
  AWS_PROFILE?: string;

  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;

  OPEN_FOOD_FACTS_USER_AGENT: string;
}

function requerido(source: NodeJS.ProcessEnv, nombre: string): string {
  const valor = textoOpcional(source[nombre]);
  if (!valor) {
    throw new Error(`Variable de entorno requerida: ${nombre}`);
  }
  return valor;
}

function textoOpcional(valor: string | undefined): string | undefined {
  const limpio = typeof valor === 'string' ? valor.trim() : '';
  return limpio || undefined;
}

export function cargarEnv(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  const nodeEnv = textoOpcional(source.NODE_ENV)?.toLowerCase() || 'development';

  const rawPort = textoOpcional(source.PORT);
  const port = rawPort ? Number(rawPort) : 3000;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT debe ser un entero entre 1 y 65535');
  }

  const rawSucursal = requerido(source, 'DEFAULT_SUCURSAL_ID');
  const defaultSucursalId = Number(rawSucursal);
  if (!/^\d+$/.test(rawSucursal) || !Number.isSafeInteger(defaultSucursalId) || defaultSucursalId < 1) {
    throw new Error('DEFAULT_SUCURSAL_ID debe ser un entero positivo');
  }

  const jwtSecret = requerido(source, 'JWT_SECRET');
  const hashidsSalt = requerido(source, 'HASHIDS_SALT');
  if (huellaSha256(jwtSecret) === HUELLA_ANTIGUA_JWT) {
    throw new Error('JWT_SECRET usa el valor por defecto inseguro del repositorio; debes rotarlo.');
  }
  if (huellaSha256(hashidsSalt) === HUELLA_ANTIGUA_SALT) {
    throw new Error('HASHIDS_SALT usa el valor por defecto inseguro del repositorio; debes rotarlo.');
  }
  if (nodeEnv === 'production') {
    if (jwtSecret.length < 32) {
      throw new Error('JWT_SECRET debe tener al menos 32 caracteres en producción.');
    }
    if (hashidsSalt.length < 16) {
      throw new Error('HASHIDS_SALT debe tener al menos 16 caracteres en producción.');
    }
  }

  const clientUrl = requerido(source, 'CLIENT_URL');
  for (const origen of clientUrl.split(',')) {
    const limpio = origen.trim();
    if (!limpio) continue;
    try {
      const parsed = new URL(limpio);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('protocolo inválido');
      }
      if (nodeEnv === 'production') {
        const host = parsed.hostname.toLowerCase();
        const esHostDesarrollo =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '::1' ||
          host === '[::1]' ||
          /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host);
        if (
          parsed.protocol !== 'https:' ||
          esHostDesarrollo ||
          host.includes('*') ||
          parsed.username ||
          parsed.password ||
          parsed.pathname !== '/' ||
          parsed.search ||
          parsed.hash
        ) {
          throw new Error('origen de producción inválido');
        }
      }
    } catch {
      throw new Error(`CLIENT_URL contiene una URL inválida: ${limpio}`);
    }
  }

  const uploadsCdnUrl = requerido(source, 'UPLOADS_CDN_URL').replace(/\/+$/, '');
  try {
    const parsed = new URL(uploadsCdnUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash ||
      parsed.username ||
      parsed.password
    ) {
      throw new Error('format');
    }
  } catch {
    throw new Error('UPLOADS_CDN_URL debe ser una URL https base sin ruta, query ni credenciales.');
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    JWT_SECRET: jwtSecret,
    HASHIDS_SALT: hashidsSalt,
    CLIENT_URL: clientUrl,

    AWS_REGION: requerido(source, 'AWS_REGION'),
    DEFAULT_SUCURSAL_ID: defaultSucursalId,
    AWS_ACCESS_KEY_ID: textoOpcional(source.AWS_ACCESS_KEY_ID),
    AWS_SECRET_ACCESS_KEY: textoOpcional(source.AWS_SECRET_ACCESS_KEY),
    AWS_SESSION_TOKEN: textoOpcional(source.AWS_SESSION_TOKEN),
    AWS_BUCKET_NAME: requerido(source, 'AWS_BUCKET_NAME'),
    UPLOADS_CDN_URL: uploadsCdnUrl,

    DYNAMODB_TABLE: requerido(source, 'DYNAMODB_TABLE'),
    DYNAMODB_ENDPOINT: textoOpcional(source.DYNAMODB_ENDPOINT),
    DYNAMODB_ACCESS_KEY_ID: textoOpcional(source.DYNAMODB_ACCESS_KEY_ID),
    DYNAMODB_SECRET_ACCESS_KEY: textoOpcional(source.DYNAMODB_SECRET_ACCESS_KEY),
    AWS_PROFILE: textoOpcional(source.AWS_PROFILE),

    GOOGLE_CLIENT_ID: requerido(source, 'GOOGLE_CLIENT_ID'),
    GOOGLE_CLIENT_SECRET: requerido(source, 'GOOGLE_CLIENT_SECRET'),

    OPEN_FOOD_FACTS_USER_AGENT:
      textoOpcional(source.OPEN_FOOD_FACTS_USER_AGENT) || 'TiendaInventario/0.0.1 (contacto: administrador local)',
  };
}

export const env = cargarEnv(process.env);
