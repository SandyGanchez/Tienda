#!/usr/bin/env node
/**
 * Prepara y verifica las imágenes públicas existentes para servirse por CloudFront OAC.
 *
 * - Copia server-side (sin borrar originales) los objetos legacy `productos/*` y `tienda/*`
 *   a `uploads/productos/*` y `uploads/tienda/*`, que es el prefijo servido por las
 *   behaviors `/uploads/productos/*` y `/uploads/tienda/*` de CloudFront.
 * - Nunca toca `comprobantes/*` (privados: solo URL prefirmada autenticada).
 * - Con `--check-db` revisa DynamoDB (imagenPro/logoSuc) y comprueba que cada imagen
 *   pública referenciada exista en el bucket (origen legacy o copia nueva).
 *
 * Uso:
 *   node backend/scripts/migrate-uploads-cdn.js --dry-run --check-db
 *   node backend/scripts/migrate-uploads-cdn.js --check-db
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { S3Client, ListObjectsV2Command, CopyObjectCommand } = require('@aws-sdk/client-s3');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand } = require('@aws-sdk/lib-dynamodb');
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

function readTfOutput(name, profile) {
  try {
    const terraformDir = path.join(__dirname, '..', '..', 'terraform');
    const output = execFileSync('terraform', ['-chdir=' + terraformDir, 'output', '-raw', name], {
      encoding: 'utf8',
      env: { ...process.env, ...(profile ? { AWS_PROFILE: profile } : {}) },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 30000,
    });
    return output.trim() || null;
  } catch {
    return null;
  }
}

async function listAll(s3, bucket) {
  const items = new Map();
  let continuationToken;
  do {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      }),
    );
    for (const obj of res.Contents || []) {
      if (obj.Key) {
        items.set(obj.Key, {
          size: Number(obj.Size || 0),
          etag: (obj.ETag || '').replace(/"/g, ''),
        });
      }
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);
  return items;
}

function claveLegacyDesdeValor(valor) {
  if (!valor || typeof valor !== 'string') return null;
  const limpio = valor.trim();
  if (!limpio) return null;

  let key = limpio;
  if (/^https?:\/\//i.test(limpio)) {
    try {
      const url = new URL(limpio);
      if (!/(^|\.)amazonaws\.com$/i.test(url.hostname)) return { tipo: 'externa' };
      key = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    } catch {
      return { tipo: 'invalida' };
    }
  } else if (limpio.startsWith('/')) {
    key = limpio.replace(/^\/+/, '');
  }

  if (key.startsWith('comprobantes/')) return { tipo: 'privada' };
  if (key.startsWith('uploads/productos/') || key.startsWith('uploads/tienda/')) {
    return { tipo: 'publica', key, keyDestino: key };
  }
  if (key.startsWith('productos/') || key.startsWith('tienda/')) {
    return { tipo: 'publica', key, keyDestino: `uploads/${key}` };
  }
  return { tipo: 'otra' };
}

async function verificarDynamoDb(ddb, table, objetosEnBucket) {
  const resumen = {
    tabla: table,
    elementosConImagen: 0,
    publicas: 0,
    externas: 0,
    privadas: 0,
    otras: 0,
    encontradas: 0,
    faltantes: [],
  };
  let exclusiveStartKey;
  do {
    const res = await ddb.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression: '#img, #logo',
        ExpressionAttributeNames: { '#img': 'imagenPro', '#logo': 'logoSuc' },
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );
    for (const item of res.Items || []) {
      const valores = [item.imagenPro, item.logoSuc].filter((v) => typeof v === 'string' && v.trim());
      if (!valores.length) continue;
      resumen.elementosConImagen++;
      for (const valor of valores) {
        const info = claveLegacyDesdeValor(valor);
        if (!info) continue;
        if (info.tipo === 'externa') resumen.externas++;
        else if (info.tipo === 'privada') resumen.privadas++;
        else if (info.tipo !== 'publica') resumen.otras++;
        else {
          resumen.publicas++;
          if (objetosEnBucket.has(info.keyDestino) || objetosEnBucket.has(info.key)) resumen.encontradas++;
          else if (resumen.faltantes.length < 20) resumen.faltantes.push(info.keyDestino);
        }
      }
    }
    exclusiveStartKey = res.IsTruncated ? res.LastEvaluatedKey : undefined;
  } while (exclusiveStartKey);
  return resumen;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const region = args.region || 'us-east-1';
  const profile = args.profile || process.env.AWS_PROFILE || 'terra-profile';
  const bucket = args.bucket || readTfOutput('uploads_bucket_name', profile) || 'tienda-donapaty-uploads';
  const table = args.table || readTfOutput('dynamodb_table_name', profile) || 'tienda-donapaty-table-production';
  const dryRun = Boolean(args['dry-run']);

  const credentials = fromIni({ profile });
  const s3 = new S3Client({ region, credentials });
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region, credentials }));

  console.log(`[uploads-cdn] Bucket: ${bucket} · region: ${region} · modo: ${dryRun ? 'dry-run' : 'copiar'}`);
  const antes = await listAll(s3, bucket);

  const legacy = [...antes.keys()].filter((k) => k.startsWith('productos/') || k.startsWith('tienda/'));
  const copiados = [];
  const existentes = [];
  const errores = [];

  for (const key of legacy) {
    const destino = `uploads/${key}`;
    const origenMeta = antes.get(key);
    const destinoMeta = antes.get(destino);
    if (destinoMeta && destinoMeta.size === origenMeta.size && destinoMeta.etag === origenMeta.etag) {
      existentes.push(destino);
      continue;
    }
    if (dryRun) {
      copiados.push({ origen: key, destino, bytes: origenMeta.size });
      continue;
    }
    try {
      await s3.send(
        new CopyObjectCommand({
          Bucket: bucket,
          Key: destino,
          CopySource: encodeURIComponent(`${bucket}/${key}`),
          MetadataDirective: 'COPY',
        }),
      );
      copiados.push({ origen: key, destino, bytes: origenMeta.size });
    } catch (err) {
      errores.push({ origen: key, error: err?.message || String(err) });
    }
  }

  const despues = dryRun ? null : await listAll(s3, bucket);
  const faltantes = legacy.filter((key) => {
    const destino = `uploads/${key}`;
    const meta = (despues || antes).get(destino);
    return !meta || meta.size !== antes.get(key).size;
  });

  console.log(
    JSON.stringify(
      {
        legacyPublicos: legacy.length,
        yaCopiados: existentes.length,
        copiadosEnEstaEjecucion: copiados.length,
        errores: errores.length,
        faltantesDespuesDeCopiar: faltantes.length,
        muestraFaltantes: faltantes.slice(0, 10),
        comprobantesIntactos: [...antes.keys()].filter((k) => k.startsWith('comprobantes/')).length,
        dryRun,
      },
      null,
      2,
    ),
  );

  if (args['check-db']) {
    const dbResumen = await verificarDynamoDb(ddb, table, despues || antes);
    console.log('[uploads-cdn] Verificación DynamoDB:', JSON.stringify(dbResumen, null, 2));
  }

  if (errores.length) {
    console.error('[uploads-cdn] Errores de copia:', errores.slice(0, 10));
    process.exit(1);
  }
  if (!dryRun && faltantes.length) {
    console.error('[uploads-cdn] Faltan copias tras la migración.');
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[uploads-cdn] Error inesperado:', err);
    process.exit(1);
  });
}

module.exports = { claveLegacyDesdeValor };
