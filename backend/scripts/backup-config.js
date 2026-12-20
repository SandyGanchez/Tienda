#!/usr/bin/env node
/**
 * Respaldar archivos locales de configuración/secretos en S3 privado (bucket de backups),
 * con manifiesto de tamaños y SHA-256. No imprime el contenido de los archivos.
 *
 * Uso:
 *   node backend/scripts/backup-config.js --profile terra-profile --region us-east-1 \
 *     --backup-bucket tienda-donapaty-backups-293626296338
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { fromIni } = require('@aws-sdk/credential-provider-ini');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

function utcTimestamp(date = new Date()) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}`;
}

const DEFAULT_FILES = [
  'backend/.env',
  'terraform/terraform.tfvars',
  'terraform/terraform.tfstate',
  'terraform/terraform.tfstate.backup',
  'backend/src/config/fcm-credentials.json',
  'backups/keys/ota-private.pem',
  'backups/keys/tienda-release.p12',
  'backups/keys/keystore-credentials.txt',
  'android/keystore/tienda-release.p12',
  'android/keystore.properties',
  'android/app/google-services.json',
];

// En el respaldo por defecto estos archivos son obligatorios: sin ellos no se
// pueden firmar APK/OTA, autenticar Google/FCM ni reconstruir la infraestructura.
const CRITICAL_FILES = new Set([
  'terraform/terraform.tfvars',
  'backend/src/config/fcm-credentials.json',
  'backups/keys/ota-private.pem',
  'backups/keys/tienda-release.p12',
  'backups/keys/keystore-credentials.txt',
  'android/keystore/tienda-release.p12',
  'android/keystore.properties',
  'android/app/google-services.json',
]);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const region = args.region || 'us-east-1';
  const profile = args.profile || 'terra-profile';
  const backupBucket = args['backup-bucket'] || 'tienda-donapaty-backups-293626296338';
  const timestamp = args.timestamp || utcTimestamp();
  const repoRoot = path.resolve(__dirname, '../..');

  const credentials = profile ? fromIni({ profile }) : undefined;
  const s3 = new S3Client({ region, ...(credentials ? { credentials } : {}) });

  const usandoDefault = typeof args.files !== 'string';
  const filesArg = usandoDefault
    ? DEFAULT_FILES
    : args.files
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean);
  const entries = [];

  console.log(`[backup-config] Bucket=s3://${backupBucket}/config/${timestamp}/ Perfil=${profile}`);

  for (const relPath of filesArg) {
    const absPath = path.resolve(repoRoot, relPath);
    if (!absPath.startsWith(repoRoot + path.sep)) {
      throw new Error(`Ruta fuera del repo rechazada: ${relPath}`);
    }
    if (usandoDefault && CRITICAL_FILES.has(relPath)) {
      if (!fs.existsSync(absPath)) {
        throw new Error(`[backup-config] Falta archivo crítico obligatorio: ${relPath}`);
      }
      if (fs.statSync(absPath).size === 0) {
        throw new Error(`[backup-config] Archivo crítico vacío: ${relPath}`);
      }
    }
  }

  for (const relPath of filesArg) {
    const absPath = path.resolve(repoRoot, relPath);
    if (!absPath.startsWith(repoRoot + path.sep)) {
      throw new Error(`Ruta fuera del repo rechazada: ${relPath}`);
    }
    if (!fs.existsSync(absPath)) {
      console.warn(`[backup-config] Omitido (no existe): ${relPath}`);
      entries.push({ path: relPath, skipped: true, reason: 'not_found' });
      continue;
    }
    const data = fs.readFileSync(absPath);
    if (data.length === 0) {
      console.warn(`[backup-config] Omitido (archivo vacío; state remoto gestionado en S3): ${relPath}`);
      entries.push({ path: relPath, skipped: true, reason: 'empty_file' });
      continue;
    }
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    const key = `config/${timestamp}/${relPath.replace(/\\/g, '/')}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: backupBucket,
        Key: key,
        Body: data,
        ContentType: 'application/octet-stream',
        ServerSideEncryption: 'AES256',
        Metadata: { sha256 },
      }),
    );
    entries.push({ path: relPath, key, sizeBytes: data.length, sha256, uploaded: true });
    console.log(`[backup-config] Subido ${relPath} (${data.length} bytes, sha256=${sha256.slice(0, 12)}…)`);
  }

  const manifest = {
    type: 'config-backup',
    timestamp,
    region,
    backupBucket,
    prefix: `config/${timestamp}/`,
    files: entries,
  };

  const evidenceDir = path.resolve(repoRoot, 'backups/evidence');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const localPath = path.join(evidenceDir, `config-${timestamp}.json`);
  fs.writeFileSync(localPath, JSON.stringify(manifest, null, 2), 'utf8');

  const manifestKey = `manifests/config-${timestamp}.json`;
  await s3.send(
    new PutObjectCommand({
      Bucket: backupBucket,
      Key: manifestKey,
      Body: JSON.stringify(manifest, null, 2),
      ContentType: 'application/json',
    }),
  );

  console.log(`[backup-config] Evidencia local: ${localPath}`);
  console.log(`[backup-config] Evidencia S3: s3://${backupBucket}/${manifestKey}`);
  console.log(
    JSON.stringify(
      {
        timestamp,
        uploaded: entries.filter((e) => e.uploaded).length,
        skipped: entries.filter((e) => e.skipped).length,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error('[backup-config] ERROR:', err?.message || err);
  process.exit(1);
});
