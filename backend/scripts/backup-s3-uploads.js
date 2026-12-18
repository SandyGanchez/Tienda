#!/usr/bin/env node
/**
 * Respaldo 1:1 del bucket de uploads (server-side copy) con manifiesto, comparación
 * de conteos/bytes y verificación SHA-256 por muestreo. Sin `--delete` sobre el origen.
 *
 * Uso:
 *   node backend/scripts/backup-s3-uploads.js --profile terra-profile --region us-east-1 \
 *     --source-bucket tienda-donapaty-uploads --backup-bucket tienda-donapaty-backups-293626296338
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  S3Client,
  ListObjectsV2Command,
  CopyObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3');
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function listAll(s3, bucket, prefix) {
  const items = [];
  let continuationToken;
  do {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      }),
    );
    for (const obj of res.Contents || []) {
      if (obj.Key) {
        items.push({
          key: obj.Key,
          size: Number(obj.Size || 0),
          etag: (obj.ETag || '').replace(/"/g, ''),
          lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
        });
      }
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);
  return items;
}

async function copyObject(s3, sourceBucket, backupBucket, sourceKey, destKey) {
  const copySource = encodeURIComponent(`${sourceBucket}/${sourceKey}`);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await s3.send(
        new CopyObjectCommand({
          Bucket: backupBucket,
          Key: destKey,
          CopySource: copySource,
          MetadataDirective: 'COPY',
        }),
      );
      return;
    } catch (err) {
      if (attempt === 5) throw err;
      console.warn(`[backup-s3] Reintento ${attempt} para ${sourceKey}: ${err?.message || err}`);
      await sleep(500 * attempt);
    }
  }
}

async function sha256OfObject(s3, bucket, key) {
  const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const hash = crypto.createHash('sha256');
  for await (const chunk of res.Body) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function sumSizes(items) {
  return items.reduce((acc, it) => acc + it.size, 0);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const region = args.region || 'us-east-1';
  const profile = args.profile || 'terra-profile';
  const sourceBucket = args['source-bucket'] || 'tienda-donapaty-uploads';
  const backupBucket = args['backup-bucket'] || 'tienda-donapaty-backups-293626296338';
  const timestamp = args.timestamp || utcTimestamp();
  const verifySamples = Number(args['verify-samples'] || 10);
  const concurrency = Math.max(1, Number(args.concurrency || 8));

  const credentials = profile ? fromIni({ profile }) : undefined;
  const s3 = new S3Client({ region, ...(credentials ? { credentials } : {}) });

  console.log(
    `[backup-s3] Origen=s3://${sourceBucket} Destino=s3://${backupBucket}/uploads/${timestamp}/ Perfil=${profile}`,
  );

  const sourceItems = await listAll(s3, sourceBucket, '');
  const sourceBytes = sumSizes(sourceItems);
  console.log(`[backup-s3] Objetos origen: ${sourceItems.length} | Bytes: ${sourceBytes}`);

  const destPrefix = `uploads/${timestamp}/`;
  let copied = 0;
  let failed = 0;
  const failures = [];
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= sourceItems.length) return;
      const obj = sourceItems[idx];
      const destKey = `${destPrefix}${obj.key}`;
      try {
        await copyObject(s3, sourceBucket, backupBucket, obj.key, destKey);
        copied++;
        if (copied % 25 === 0 || copied === sourceItems.length) {
          console.log(`[backup-s3] Copiados ${copied}/${sourceItems.length}`);
        }
      } catch (err) {
        failed++;
        failures.push({ key: obj.key, error: err?.message || String(err) });
        console.error(`[backup-s3] ERROR copiando ${obj.key}: ${err?.message || err}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, sourceItems.length)) }, () => worker()));
  if (failed > 0) {
    throw new Error(`Fallaron ${failed} copias: ${JSON.stringify(failures.slice(0, 10))}`);
  }

  const destItems = await listAll(s3, backupBucket, destPrefix);
  const destBytes = sumSizes(destItems);
  console.log(`[backup-s3] Objetos destino: ${destItems.length} | Bytes: ${destBytes}`);

  if (destItems.length !== sourceItems.length || destBytes !== sourceBytes) {
    throw new Error(
      `Mismatch origen/destino: origen=${sourceItems.length} objetos/${sourceBytes} bytes, destino=${destItems.length} objetos/${destBytes} bytes`,
    );
  }

  // Verificación por muestreo con SHA-256
  const shuffled = [...sourceItems].sort(() => Math.random() - 0.5);
  const samples = shuffled.slice(0, Math.min(verifySamples, shuffled.length));
  const sampleResults = [];
  for (const sample of samples) {
    const srcHash = await sha256OfObject(s3, sourceBucket, sample.key);
    const dstKey = `${destPrefix}${sample.key}`;
    const dstHash = await sha256OfObject(s3, backupBucket, dstKey);
    const match = srcHash === dstHash;
    sampleResults.push({ key: sample.key, size: sample.size, sha256: srcHash, match });
    console.log(`[backup-s3] Muestra ${match ? 'OK' : 'MISMATCH'}: ${sample.key}`);
    if (!match) throw new Error(`Checksum mismatch en ${sample.key}`);
  }

  const manifest = {
    type: 's3-uploads-backup',
    timestamp,
    region,
    sourceBucket,
    backupBucket,
    destPrefix,
    summary: {
      sourceObjectCount: sourceItems.length,
      sourceBytes,
      destObjectCount: destItems.length,
      destBytes,
      copied,
      verifiedSamples: sampleResults.length,
      checksumMatches: sampleResults.filter((s) => s.match).length,
    },
    sourceObjects: sourceItems,
    sampleVerification: sampleResults,
  };

  const evidenceDir = path.resolve(__dirname, '../../backups/evidence');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const localPath = path.join(evidenceDir, `uploads-${timestamp}.json`);
  fs.writeFileSync(localPath, JSON.stringify(manifest, null, 2), 'utf8');

  const manifestKey = `manifests/uploads-${timestamp}.json`;
  await s3.send(
    new PutObjectCommand({
      Bucket: backupBucket,
      Key: manifestKey,
      Body: JSON.stringify(manifest, null, 2),
      ContentType: 'application/json',
    }),
  );

  console.log(`[backup-s3] Evidencia local: ${localPath}`);
  console.log(`[backup-s3] Evidencia S3: s3://${backupBucket}/${manifestKey}`);
  console.log(
    JSON.stringify(
      {
        timestamp,
        destPrefix,
        sourceObjectCount: sourceItems.length,
        sourceBytes,
        destObjectCount: destItems.length,
        destBytes,
        verifiedSamples: sampleResults.length,
        checksumMatches: sampleResults.filter((s) => s.match).length,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error('[backup-s3] ERROR:', err?.message || err);
  process.exit(1);
});
