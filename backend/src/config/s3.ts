import crypto from 'crypto';
import path from 'path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from './env';
import { errorFuncional } from '../utils/formatters';
import { logError } from '../utils/logger';

const isLambda = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV);

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const PRESIGN_EXPIRES_IN = 900;
export const UPLOADS_CDN_URL = env.UPLOADS_CDN_URL.replace(/\/+$/, '');

export const s3Client = new S3Client({
  region: env.AWS_REGION,
  credentials:
    !isLambda && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
      ? {
          accessKeyId: env.AWS_ACCESS_KEY_ID,
          secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
          sessionToken: env.AWS_SESSION_TOKEN,
        }
      : undefined,
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

export const s3Bucket = env.AWS_BUCKET_NAME;
export const s3Region = env.AWS_REGION;

export const extensionesImagen = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

export const extensionesComprobante = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['application/pdf', '.pdf'],
]);

export type UploadFolder = 'productos' | 'tienda' | 'comprobantes';

const PREFIJO_POR_FOLDER: Record<UploadFolder, string> = {
  productos: 'uploads/productos',
  tienda: 'uploads/tienda',
  comprobantes: 'comprobantes',
};

function esKeyS3Permitida(key: string): boolean {
  if (!key || key.includes('..') || key.length > 1024) return false;
  if (!/^(uploads\/(productos|tienda)|productos|tienda|comprobantes)\//.test(key)) return false;
  return /^[A-Za-z0-9/_-][A-Za-z0-9/_.-]*$/.test(key);
}

function normalizarKeyDesdePathname(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname.replace(/^\/+/, ''));
  } catch {
    return null;
  }
  return esKeyS3Permitida(decoded) ? decoded : null;
}

/**
 * Extrae la key S3 relativa desde una key directa o una URL (S3 legacy o CloudFront).
 * No acepta rutas locales relativas tipo `/uploads/...`.
 */
export function extraerKeyS3(ruta?: string | null): string | null {
  if (!ruta || typeof ruta !== 'string') return null;
  const valor = ruta.trim();
  if (!valor) return null;
  if (/\.\.|%2e/i.test(valor)) return null;

  if (/^s3:\/\//i.test(valor)) {
    const sinBucket = valor.replace(/^s3:\/\/[^/]+\//i, '');
    return esKeyS3Permitida(sinBucket) ? sinBucket : null;
  }

  if (/^https?:\/\//i.test(valor)) {
    try {
      const url = new URL(valor);
      return normalizarKeyDesdePathname(url.pathname);
    } catch {
      return null;
    }
  }

  if (valor.startsWith('/')) return null;
  const sinQuery = valor.split('?')[0].split('#')[0];
  return esKeyS3Permitida(sinQuery) ? sinQuery : null;
}

export function esUrlS3(ruta?: string | null): boolean {
  return extraerKeyS3(ruta) !== null;
}

export function construirPrefijoUpload(folder: UploadFolder, ownerSegments: Array<string | number>): string {
  const raiz = PREFIJO_POR_FOLDER[folder];
  if (!raiz) throw errorFuncional('Tipo de upload no válido.', 400);
  if (!Array.isArray(ownerSegments) || ownerSegments.length === 0) {
    throw errorFuncional('Falta el identificador del recurso para la subida.', 400);
  }
  const segmentos = ownerSegments.map((segmento) => String(segmento ?? '').trim());
  if (segmentos.some((segmento) => !/^[0-9A-Za-z_-]{1,64}$/.test(segmento))) {
    throw errorFuncional('Identificador de recurso inválido para la subida.', 400);
  }
  return `${raiz}/${segmentos.join('/')}/`;
}

export function validarKeyEnPrefijo(
  folder: UploadFolder,
  ownerSegments: Array<string | number>,
  keyOUrl: string,
): string {
  const key = extraerKeyS3(keyOUrl);
  if (!key) throw errorFuncional('La clave del archivo no es válida.', 400);
  const prefijo = construirPrefijoUpload(folder, ownerSegments);
  if (!key.startsWith(prefijo) || key.length <= prefijo.length || key.includes('..')) {
    throw errorFuncional('La clave del archivo no corresponde al recurso solicitado.', 400);
  }
  return key;
}

export function urlPublicaUpload(keyOUrl: string): string {
  const key = extraerKeyS3(keyOUrl);
  if (!key) throw errorFuncional('La clave del archivo no es válida.', 400);
  let rutaPublica: string | null = null;
  if (key.startsWith('uploads/productos/') || key.startsWith('uploads/tienda/')) {
    rutaPublica = key;
  } else if (key.startsWith('productos/') || key.startsWith('tienda/')) {
    rutaPublica = `uploads/${key}`;
  }
  if (!rutaPublica) {
    throw errorFuncional('La clave no corresponde a un archivo público.', 400);
  }
  return `${UPLOADS_CDN_URL}/${rutaPublica}`;
}

/**
 * Normaliza URLs públicas de imágenes (productos/tienda) al CloudFront configurado.
 * Los comprobantes nunca tienen URL pública: devuelve null.
 */
export function normalizarUrlArchivoPublico(ruta?: string | null): string | null {
  if (!ruta || typeof ruta !== 'string') return null;
  const valor = ruta.trim();
  if (!valor) return null;
  if (valor.startsWith('comprobantes/')) return null;

  if (/^https?:\/\//i.test(valor)) {
    try {
      const url = new URL(valor);
      const key = normalizarKeyDesdePathname(url.pathname);
      if (key) {
        if (key.startsWith('productos/') || key.startsWith('tienda/')) {
          return urlPublicaUpload(key);
        }
        if (key.startsWith('uploads/productos/') || key.startsWith('uploads/tienda/')) {
          return `${UPLOADS_CDN_URL}/${key}`;
        }
        return null;
      }
      if (url.pathname.includes('/comprobantes/')) return null;
      return valor;
    } catch {
      return null;
    }
  }

  if (valor.startsWith('/uploads/productos/') || valor.startsWith('/uploads/tienda/')) {
    return `${UPLOADS_CDN_URL}${valor}`;
  }
  if (valor.startsWith('productos/') || valor.startsWith('tienda/')) {
    try {
      return urlPublicaUpload(valor);
    } catch {
      return null;
    }
  }
  if (valor.startsWith('uploads/productos/') || valor.startsWith('uploads/tienda/')) {
    try {
      return urlPublicaUpload(valor);
    } catch {
      return null;
    }
  }
  return valor;
}

export function limpiarNombreArchivo(nombreOriginal?: string | null, fallback = 'archivo'): string {
  if (!nombreOriginal || typeof nombreOriginal !== 'string') return fallback;

  const nombre = path.basename(nombreOriginal.trim());
  const parsedExt = path.extname(nombre);
  let base = parsedExt ? nombre.slice(0, nombre.length - parsedExt.length) : nombre;

  base = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  base = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/_+/g, '_')
    .replace(/^[-_.]+/, '')
    .replace(/[-_.]+$/, '');

  if (!base) base = fallback;
  base = base.slice(0, 80);

  const extLimpia = parsedExt.replace(/[^a-zA-Z0-9.]/g, '').toLowerCase();
  return `${base}${extLimpia}`;
}

export interface PresignedUploadOptions {
  folder: UploadFolder;
  mimeType: string;
  contentLength: number;
  ownerSegments: Array<string | number>;
  nombreArchivoOriginal?: string;
}

export interface PresignedUploadResult {
  uploadUrl: string;
  key: string;
  publicUrl?: string;
  fileName: string;
  expiresIn: number;
  maxBytes: number;
}

export interface VerificacionSubida {
  key: string;
  mimeType: string;
  sizeBytes: number;
}

export async function generarPresignedUpload({
  folder,
  mimeType,
  contentLength,
  ownerSegments,
  nombreArchivoOriginal,
}: PresignedUploadOptions): Promise<PresignedUploadResult> {
  const mime = (mimeType || '').trim().toLowerCase();
  const permitidos = folder === 'comprobantes' ? extensionesComprobante : extensionesImagen;
  if (!permitidos.has(mime)) {
    throw errorFuncional('Tipo de archivo no permitido para esta subida.', 400);
  }

  const size = Number(contentLength);
  if (!Number.isInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) {
    throw errorFuncional(`El archivo debe pesar entre 1 byte y ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`, 400);
  }

  const prefijo = construirPrefijoUpload(folder, ownerSegments);
  const extension = permitidos.get(mime);
  if (!extension) throw errorFuncional('Tipo de archivo no permitido para esta subida.', 400);

  let nombreBase = '';
  if (nombreArchivoOriginal) {
    const seguro = limpiarNombreArchivo(nombreArchivoOriginal);
    nombreBase = path.basename(seguro, path.extname(seguro)).slice(0, 40);
  }
  const fileName = nombreBase
    ? `${crypto.randomUUID()}-${nombreBase}${extension}`
    : `${crypto.randomUUID()}${extension}`;
  const key = `${prefijo}${fileName}`;

  const command = new PutObjectCommand({
    Bucket: s3Bucket,
    Key: key,
    ContentType: mime,
    ContentLength: size,
  });

  const uploadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: PRESIGN_EXPIRES_IN,
    signableHeaders: new Set(['content-type', 'content-length']),
  });

  const resultado: PresignedUploadResult = {
    uploadUrl,
    key,
    fileName,
    expiresIn: PRESIGN_EXPIRES_IN,
    maxBytes: MAX_UPLOAD_BYTES,
  };
  if (folder !== 'comprobantes') {
    resultado.publicUrl = urlPublicaUpload(key);
  }
  return resultado;
}

function esErrorNoEncontradoS3(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const detalle = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return detalle.name === 'NotFound' || detalle.name === 'NoSuchKey' || detalle.$metadata?.httpStatusCode === 404;
}

export async function verificarObjetoSubido(
  keyOUrl: string,
  opciones: { mimePermitidos: Set<string> | Map<string, string>; maxBytes?: number },
): Promise<VerificacionSubida> {
  const key = extraerKeyS3(keyOUrl);
  if (!key) throw errorFuncional('La clave del archivo no es válida.', 400);

  let head;
  try {
    head = await s3Client.send(new HeadObjectCommand({ Bucket: s3Bucket, Key: key }));
  } catch (error: unknown) {
    if (esErrorNoEncontradoS3(error)) {
      throw errorFuncional('El archivo no fue subido a S3.', 400);
    }
    throw error;
  }

  const permitidos: Set<string> =
    opciones.mimePermitidos instanceof Map ? new Set(opciones.mimePermitidos.keys()) : opciones.mimePermitidos;
  const maxBytes = opciones.maxBytes ?? MAX_UPLOAD_BYTES;
  const sizeBytes = Number(head.ContentLength ?? 0);
  const mimeType = (head.ContentType || '').split(';')[0].trim().toLowerCase();

  if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > maxBytes) {
    await eliminarObjetoS3(key);
    throw errorFuncional('El archivo subido está vacío o excede el tamaño permitido.', 400);
  }
  if (!permitidos.has(mimeType)) {
    await eliminarObjetoS3(key);
    throw errorFuncional('El tipo de archivo subido no está permitido.', 400);
  }

  return { key, mimeType, sizeBytes };
}

export async function generarPresignedDownload(
  keyOUrl: string,
  filename?: string | null,
  mimeType?: string | null,
): Promise<string> {
  const key = extraerKeyS3(keyOUrl);
  if (!key) throw errorFuncional('La clave del archivo no es válida.', 400);
  const nombreLimpio = limpiarNombreArchivo(filename || path.basename(key) || 'comprobante');
  const command = new GetObjectCommand({
    Bucket: s3Bucket,
    Key: key,
    ResponseContentType: mimeType || undefined,
    ResponseContentDisposition: `inline; filename="${nombreLimpio}"; filename*=UTF-8''${encodeURIComponent(nombreLimpio)}`,
  });
  return await getSignedUrl(s3Client, command, { expiresIn: PRESIGN_EXPIRES_IN });
}

export async function eliminarObjetoS3(rutaOKey?: string | null): Promise<void> {
  const key = extraerKeyS3(rutaOKey);
  if (!key || !s3Bucket) return;
  try {
    await s3Client.send(new DeleteObjectCommand({ Bucket: s3Bucket, Key: key }));
  } catch (err: unknown) {
    const mensaje = err instanceof Error ? err.message : String(err);
    logError('s3_eliminar_objeto_error', { mensaje });
  }
}
