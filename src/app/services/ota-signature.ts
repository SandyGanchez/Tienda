import { OTA_PUBLIC_KEY_SPKI_PEM } from '../../environments/ota-public-key';

export const OTA_SIGNATURE_ALGORITHM = 'RSA-PSS-SHA256' as const;

export interface ManifiestoOtaFirmable {
  version: string;
  url: string;
  sha256: string;
  apkUrl?: string;
  apkWebUrl?: string;
  apkVersion?: string;
  apkVersionCode?: number;
  requiereReinstalacion?: boolean;
  mandatory?: boolean;
  signatureAlgorithm?: string;
  signature?: string;
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function esUrlHttps(valor: unknown): valor is string {
  return typeof valor === 'string' && valor.length <= 2048 && /^https:\/\/[^\s]+$/i.test(valor);
}

export function construirMensajeFirmaOta(manifest: ManifiestoOtaFirmable): string {
  return [
    manifest.version,
    manifest.url,
    manifest.sha256,
    manifest.apkUrl ?? '',
    manifest.apkVersion ?? '',
    manifest.apkVersionCode === undefined || manifest.apkVersionCode === null ? '' : String(manifest.apkVersionCode),
    manifest.requiereReinstalacion ? '1' : '0',
    manifest.mandatory ? '1' : '0',
  ].join('|');
}

export function validarFormatoManifiestoOta(raw: unknown): raw is ManifiestoOtaFirmable {
  if (!esObjeto(raw)) return false;
  const version = raw['version'];
  const url = raw['url'];
  const sha256 = raw['sha256'];
  const signature = raw['signature'];
  const algorithm = raw['signatureAlgorithm'];

  if (typeof version !== 'string' || !/^[0-9A-Za-z._-]{1,64}$/.test(version)) return false;
  if (!esUrlHttps(url)) return false;
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) return false;
  if (algorithm !== OTA_SIGNATURE_ALGORITHM) return false;
  if (typeof signature !== 'string' || signature.length === 0 || signature.length > 2048) return false;
  if (raw['apkUrl'] !== undefined && !esUrlHttps(raw['apkUrl'])) return false;
  if (raw['apkWebUrl'] !== undefined && !esUrlHttps(raw['apkWebUrl'])) return false;
  if (raw['apkVersion'] !== undefined && typeof raw['apkVersion'] !== 'string') return false;
  if (
    raw['apkVersionCode'] !== undefined &&
    (typeof raw['apkVersionCode'] !== 'number' || !Number.isInteger(raw['apkVersionCode']) || raw['apkVersionCode'] < 1)
  ) {
    return false;
  }
  if (raw['requiereReinstalacion'] !== undefined && typeof raw['requiereReinstalacion'] !== 'boolean') return false;
  if (raw['mandatory'] !== undefined && typeof raw['mandatory'] !== 'boolean') return false;
  return true;
}

/**
 * Verifica que una URL del manifiesto sea HTTPS, sin credenciales/query/hash,
 * mismo origen que CloudFront y bajo la ruta esperada (evita prefijos engañosos).
 */
export function esUrlPermitidaOta(
  valor: unknown,
  cloudFrontBase: string,
  prefijoRuta: '/' | '/updates/' | '/downloads/',
): valor is string {
  if (typeof valor !== 'string' || valor.length > 2048) return false;
  try {
    const base = new URL(cloudFrontBase);
    const url = new URL(valor);
    if (base.protocol !== 'https:' || url.protocol !== 'https:') return false;
    if (url.origin !== base.origin) return false;
    if (url.username || url.password || url.search || url.hash) return false;
    if (!url.pathname.startsWith(prefijoRuta)) return false;
    if (prefijoRuta === '/') return url.pathname === '/';
    return url.pathname.length > prefijoRuta.length;
  } catch {
    return false;
  }
}

/**
 * Valida las URLs del manifiesto OTA contra el CloudFront configurado.
 * Se ejecuta después de verificar la firma RSA-PSS.
 */
export function coincideChecksumSha256(calculado: unknown, esperado: unknown): boolean {
  if (typeof calculado !== 'string' || typeof esperado !== 'string') return false;
  if (!/^[a-f0-9]{64}$/i.test(esperado)) return false;
  return calculado.toLowerCase() === esperado.toLowerCase();
}

export function validarUrlsManifiestoOta(manifest: ManifiestoOtaFirmable, cloudFrontBase: string): boolean {
  const base = cloudFrontBase.replace(/\/+$/, '');
  if (!esUrlPermitidaOta(manifest.url, base, '/updates/')) return false;
  if (manifest.apkUrl !== undefined && !esUrlPermitidaOta(manifest.apkUrl, base, '/downloads/')) return false;
  if (manifest.apkWebUrl !== undefined && !esUrlPermitidaOta(manifest.apkWebUrl, base, '/')) return false;
  return true;
}

function pemABytes(pem: string): Uint8Array {
  const base64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function base64ABytes(base64: string): Uint8Array {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

/**
 * Verifica la firma RSA-PSS-SHA256 del manifiesto OTA con la clave pública embebida.
 * Rechaza manifiestos sin firma, URLs no HTTPS, hashes inválidos o firmas manipuladas.
 */
export async function verificarFirmaManifiestoOta(
  raw: unknown,
  publicKeySpkiPem: string = OTA_PUBLIC_KEY_SPKI_PEM,
): Promise<boolean> {
  if (!validarFormatoManifiestoOta(raw)) return false;
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return false;
    const key = await subtle.importKey(
      'spki',
      pemABytes(publicKeySpkiPem) as BufferSource,
      { name: 'RSA-PSS', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const datos = new TextEncoder().encode(construirMensajeFirmaOta(raw));
    const firma = base64ABytes(raw.signature as string) as BufferSource;
    return await subtle.verify({ name: 'RSA-PSS', saltLength: 32 }, key, firma, datos);
  } catch {
    return false;
  }
}
