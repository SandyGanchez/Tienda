#!/usr/bin/env node
/**
 * Genera el par de llaves RSA para firmar manifiestos OTA (RSA-PSS-SHA256).
 * - Llave privada: backups/keys/ota-private.pem (ignorada por git; respaldar en gestor de contraseñas/secretos).
 * - Llave pública: src/environments/ota-public-key.ts (se incrusta en la app).
 *
 * Uso: node scripts/generate-ota-keys.js [--force]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const repoRoot = path.resolve(__dirname, '..');
const privateKeyPath = path.join(repoRoot, 'backups', 'keys', 'ota-private.pem');
const publicTsPath = path.join(repoRoot, 'src', 'environments', 'ota-public-key.ts');
const force = process.argv.includes('--force');

if (fs.existsSync(privateKeyPath) && !force) {
  console.error(`Ya existe la llave privada OTA en ${privateKeyPath}. Usa --force solo si vas a rotar la llave.`);
  process.exit(1);
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: {
    type: 'spki',
    format: 'pem',
  },
  privateKeyEncoding: {
    type: 'pkcs8',
    format: 'pem',
  },
});

// Capgo Updater espera la clave pública en formato PKCS#1 ("BEGIN RSA PUBLIC KEY").
const publicPkcs1 = crypto.createPublicKey(publicKey).export({ type: 'pkcs1', format: 'pem' }).toString();

fs.mkdirSync(path.dirname(privateKeyPath), { recursive: true });
fs.writeFileSync(privateKeyPath, privateKey, { encoding: 'utf8', mode: 0o600 });

const ts = `// Archivo generado por scripts/generate-ota-keys.js — NO editar a mano.
// Clave pública para verificar la firma RSA-PSS-SHA256 de los manifiestos OTA.
export const OTA_PUBLIC_KEY_SPKI_PEM = ${JSON.stringify(publicKey)};

// La misma clave en formato PKCS#1, requerida por CapacitorUpdater.publicKey (Capgo).
export const OTA_PUBLIC_KEY_PKCS1_PEM = ${JSON.stringify(publicPkcs1)};
`;
fs.mkdirSync(path.dirname(publicTsPath), { recursive: true });
fs.writeFileSync(publicTsPath, ts, 'utf8');

console.log(`[ota-keys] Llave privada generada en: ${privateKeyPath}`);
console.log('[ota-keys] Guárdala en tu gestor de contraseñas y respáldala de forma cifrada; nunca la subas a git.');
console.log(`[ota-keys] Clave pública escrita en: ${publicTsPath}`);
