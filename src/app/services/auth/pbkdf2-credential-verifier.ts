import { Injectable } from '@angular/core';
import { CredentialVerifier, CredencialKdf, PBKDF2_ALGORITMO } from './credential-verifier.interface';

export const PBKDF2_ITERACIONES = 210_000;
export const PBKDF2_VERSION = 1;
const SALT_BYTES = 16;
const HASH_BITS = 256;

function bytesAHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexABytes(hex: string): Uint8Array {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error('Valor hexadecimal inválido');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function igualdadTiempoConstante(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

@Injectable({ providedIn: 'root' })
export class Pbkdf2Sha256CredentialVerifier implements CredentialVerifier {
  async derivar(password: string, saltHex?: string): Promise<CredencialKdf> {
    if (typeof password !== 'string' || password.length === 0) {
      throw new Error('La contraseña no puede estar vacía');
    }
    const salt = saltHex ? hexABytes(saltHex) : globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const hash = await this.derivarBytes(password, salt, PBKDF2_ITERACIONES);
    return {
      algoritmo: PBKDF2_ALGORITMO,
      version: PBKDF2_VERSION,
      iteraciones: PBKDF2_ITERACIONES,
      saltHex: bytesAHex(salt),
      hashHex: bytesAHex(hash),
    };
  }

  async verificar(password: string, credencial: CredencialKdf): Promise<boolean> {
    if (!credencial || credencial.algoritmo !== PBKDF2_ALGORITMO) return false;
    if (!Number.isInteger(credencial.iteraciones) || credencial.iteraciones < 100_000) return false;
    if (typeof password !== 'string' || password.length === 0) return false;

    try {
      const salt = hexABytes(credencial.saltHex);
      const esperado = hexABytes(credencial.hashHex);
      if (salt.length < SALT_BYTES || esperado.length !== HASH_BITS / 8) return false;
      const calculado = await this.derivarBytes(password, salt, credencial.iteraciones);
      return igualdadTiempoConstante(calculado, esperado);
    } catch {
      return false;
    }
  }

  requiereRehash(credencial: CredencialKdf): boolean {
    return (
      credencial.algoritmo !== PBKDF2_ALGORITMO ||
      credencial.version !== PBKDF2_VERSION ||
      credencial.iteraciones < PBKDF2_ITERACIONES
    );
  }

  private async derivarBytes(password: string, salt: Uint8Array, iteraciones: number): Promise<Uint8Array> {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      throw new Error('WebCrypto no está disponible; no se puede derivar la credencial de forma segura');
    }
    const encoder = new TextEncoder();
    const keyMaterial = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations: iteraciones,
        hash: 'SHA-256',
      },
      keyMaterial,
      HASH_BITS,
    );
    return new Uint8Array(bits);
  }
}
