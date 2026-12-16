#!/usr/bin/env node
/**
 * Restaura un export portable de DynamoDB (ExportTableToPointInTime, formato DYNAMODB_JSON)
 * desde S3 hacia una tabla DynamoDB destino (misma cuenta o cuenta externa vía --profile).
 *
 * - Verifica integridad MD5 de cada archivo .json.gz contra manifest-files.json.
 * - Crea la tabla destino con el esquema Single-Table (PK/SK/GSI1/GSI2) si se indica --create-table.
 * - Escribe por lotes de 25 con reintentos de UnprocessedItems.
 * - Verifica conteos por prefijo de PK contra la tabla destino (se puede omitir con --skip-verify).
 *
 * Uso:
 *   node backend/scripts/restore-dynamodb-export.js \
 *     --profile terra-profile --region us-east-1 \
 *     --export-prefix s3://tienda-donapaty-backups-293626296338/dynamodb-exports/20261216-203145/ \
 *     --table restore-test-20261216 --create-table [--dry-run]
 */
'use strict';

const zlib = require('zlib');
const crypto = require('crypto');
const { isDeepStrictEqual } = require('util');
const { DynamoDBClient, DescribeTableCommand, CreateTableCommand } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, BatchWriteCommand, ScanCommand, GetCommand } = require('@aws-sdk/lib-dynamodb');
const { unmarshall } = require('@aws-sdk/util-dynamodb');
const { S3Client, ListObjectsV2Command, GetObjectCommand } = require('@aws-sdk/client-s3');
const { fromIni } = require('@aws-sdk/credential-provider-ini');

const AV_TYPE_KEYS = new Set(['S', 'N', 'B', 'BOOL', 'NULL', 'M', 'L', 'SS', 'NS', 'BS']);
const PROTECTED_TABLE = 'tienda-donapaty-table-production';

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseExportPrefix(raw, bucketArg, prefixArg) {
  if (raw) {
    const withoutScheme = raw.replace(/^s3:\/\//, '');
    const slash = withoutScheme.indexOf('/');
    if (slash <= 0) throw new Error(`--export-prefix inválido: ${raw}`);
    const bucket = withoutScheme.slice(0, slash);
    let prefix = withoutScheme.slice(slash + 1);
    if (!prefix.endsWith('/')) prefix += '/';
    return { bucket, prefix };
  }
  if (!bucketArg || !prefixArg) {
    throw new Error('Debes indicar --export-prefix s3://bucket/prefijo/ (o --bucket y --prefix)');
  }
  let prefix = prefixArg.replace(/^\/+/, '');
  if (!prefix.endsWith('/')) prefix += '/';
  return { bucket: bucketArg, prefix };
}

function isAttributeValueMap(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;
  return keys.every((k) => {
    const v = obj[k];
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const typeKeys = Object.keys(v);
    return typeKeys.length >= 1 && AV_TYPE_KEYS.has(typeKeys[0]);
  });
}

function extractAttributeMap(parsed) {
  if (parsed && typeof parsed === 'object') {
    if (parsed.Item && typeof parsed.Item === 'object' && isAttributeValueMap(parsed.Item)) {
      return parsed.Item;
    }
    if (isAttributeValueMap(parsed)) return parsed;
  }
  throw new Error(
    `Formato de línea no reconocido en export: claves=${parsed ? Object.keys(parsed).slice(0, 5).join(',') : 'null'}`,
  );
}

function pkPrefixOf(pk) {
  if (pk === undefined || pk === null) return '(sin-PK)';
  const s = String(pk);
  if (s === 'COUNTERS') return 'COUNTERS';
  return s.split('#')[0];
}

function addPrefixCount(map, pk) {
  const key = pkPrefixOf(pk);
  map[key] = (map[key] || 0) + 1;
}

async function listKeys(s3, bucket, prefix) {
  const keys = [];
  let token;
  do {
    const res = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }),
    );
    for (const obj of res.Contents || []) {
      if (obj.Key) keys.push(obj.Key);
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

async function bodyToBuffer(body) {
  if (!body) return Buffer.alloc(0);
  if (typeof body.transformToByteArray === 'function') {
    const arr = await body.transformToByteArray();
    return Buffer.from(arr);
  }
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function getObjectBuffer(s3, bucket, key) {
  const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return bodyToBuffer(res.Body);
}

async function waitTableActive(ddb, tableName, timeoutMs = 5 * 60 * 1000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const res = await ddb.send(new DescribeTableCommand({ TableName: tableName }));
    const status = res.Table?.TableStatus;
    if (status === 'ACTIVE') return;
    await sleep(2000);
  }
  throw new Error(`Timeout esperando tabla ACTIVE: ${tableName}`);
}

async function ensureTargetTable(ddb, tableName, { createTable, allowExisting, allowProduction }) {
  let exists = false;
  let status = null;
  try {
    const res = await ddb.send(new DescribeTableCommand({ TableName: tableName }));
    exists = true;
    status = res.Table?.TableStatus;
  } catch (err) {
    const name = err?.name || '';
    if (name !== 'ResourceNotFoundException') throw err;
  }

  if (exists) {
    if (tableName === PROTECTED_TABLE && !allowProduction) {
      throw new Error(`Rechazado: la tabla destino es la tabla de producción (${PROTECTED_TABLE}).`);
    }
    if (!allowExisting) {
      throw new Error(
        `La tabla destino ${tableName} ya existe. Si quieres escribir en ella usa --allow-existing explícitamente.`,
      );
    }
    console.log(`[restore-ddb] Tabla destino existente ${tableName} (estado ${status}); --allow-existing recibido.`);
    await waitTableActive(ddb, tableName);
    return false;
  }

  if (!createTable) {
    throw new Error(`La tabla destino ${tableName} no existe. Pasa --create-table para crearla.`);
  }

  console.log(`[restore-ddb] Creando tabla destino ${tableName} (PAY_PER_REQUEST, PK/SK + GSI1/GSI2)...`);
  await ddb.send(
    new CreateTableCommand({
      TableName: tableName,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [
        { AttributeName: 'PK', AttributeType: 'S' },
        { AttributeName: 'SK', AttributeType: 'S' },
        { AttributeName: 'GSI1PK', AttributeType: 'S' },
        { AttributeName: 'GSI1SK', AttributeType: 'S' },
        { AttributeName: 'GSI2PK', AttributeType: 'S' },
        { AttributeName: 'GSI2SK', AttributeType: 'S' },
      ],
      KeySchema: [
        { AttributeName: 'PK', KeyType: 'HASH' },
        { AttributeName: 'SK', KeyType: 'RANGE' },
      ],
      GlobalSecondaryIndexes: [
        {
          IndexName: 'GSI1',
          KeySchema: [
            { AttributeName: 'GSI1PK', KeyType: 'HASH' },
            { AttributeName: 'GSI1SK', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
        {
          IndexName: 'GSI2',
          KeySchema: [
            { AttributeName: 'GSI2PK', KeyType: 'HASH' },
            { AttributeName: 'GSI2SK', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
      ],
    }),
  );
  await waitTableActive(ddb, tableName);
  console.log(`[restore-ddb] Tabla ${tableName} ACTIVE.`);
  return true;
}

async function writeBatchWithRetry(doc, tableName, batch, label) {
  let pending = batch;
  for (let attempt = 1; attempt <= 20; attempt++) {
    const res = await doc.send(
      new BatchWriteCommand({
        RequestItems: {
          [tableName]: pending.map((item) => ({ PutRequest: { Item: item } })),
        },
      }),
    );
    const unprocessed = res.UnprocessedItems?.[tableName] || [];
    if (unprocessed.length === 0) return;
    pending = unprocessed.map((req) => req.PutRequest.Item);
    console.warn(`[restore-ddb] ${label}: ${pending.length} ítems sin procesar; reintento ${attempt}`);
    await sleep(Math.min(2000, 100 * attempt));
  }
  throw new Error(`[restore-ddb] ${label}: no se pudieron escribir ${pending.length} ítems tras reintentos`);
}

async function scanTargetCounts(doc, tableName) {
  const counts = {};
  let total = 0;
  let lastKey;
  do {
    const res = await doc.send(
      new ScanCommand({
        TableName: tableName,
        ExclusiveStartKey: lastKey,
        ProjectionExpression: 'PK, SK',
        ConsistentRead: true,
      }),
    );
    for (const item of res.Items || []) {
      total++;
      addPrefixCount(counts, item.PK);
    }
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return { total, counts };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const region = args.region || 'us-east-1';
  const profile = args.profile || 'terra-profile';
  const tableName = args.table;
  if (!tableName || typeof tableName !== 'string') {
    throw new Error('Debes indicar --table <nombre-tabla-destino>');
  }
  const { bucket, prefix } = parseExportPrefix(args['export-prefix'], args.bucket, args.prefix);
  const dryRun = Boolean(args['dry-run']);
  const skipVerify = Boolean(args['skip-verify']);

  const credentials = profile ? fromIni({ profile }) : undefined;
  const ddb = new DynamoDBClient({ region, ...(credentials ? { credentials } : {}) });
  const doc = DynamoDBDocumentClient.from(ddb, {
    marshallOptions: { removeUndefinedValues: true, convertClassInstanceToMap: true },
    unmarshallOptions: { wrapNumbers: false },
  });
  const s3 = new S3Client({ region, ...(credentials ? { credentials } : {}) });

  console.log(
    `[restore-ddb] Export=s3://${bucket}/${prefix} -> Tabla=${tableName} (perfil=${profile}, región=${region}, dryRun=${dryRun})`,
  );

  // 1) Leer manifest-files.json si existe (para checksums MD5 e integridad)
  const allKeys = await listKeys(s3, bucket, prefix);
  const manifestKey = allKeys.find((k) => k.endsWith('/manifest-files.json'));
  let dataKeys = [];
  let manifestByKey = new Map();

  if (manifestKey) {
    const raw = (await getObjectBuffer(s3, bucket, manifestKey)).toString('utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const entry = JSON.parse(trimmed);
      if (entry.dataFileS3Key) {
        dataKeys.push(entry.dataFileS3Key);
        manifestByKey.set(entry.dataFileS3Key, entry);
      }
    }
    console.log(`[restore-ddb] manifest-files.json encontrado: ${dataKeys.length} archivos de datos.`);
  } else {
    dataKeys = allKeys.filter((k) => k.endsWith('.json.gz') || k.endsWith('.json'));
    console.log(`[restore-ddb] Sin manifest-files.json; usando ${dataKeys.length} archivos detectados por extensión.`);
  }
  if (dataKeys.length === 0) throw new Error('No se encontraron archivos de datos del export en el prefijo indicado.');

  let filesProcessed = 0;
  let md5Verified = 0;
  let itemsRead = 0;
  const expectedPrefixCounts = {};
  const batches = [];
  let currentBatch = [];
  let sampleAttributeNames = null;

  for (const key of dataKeys) {
    const entry = manifestByKey.get(key);
    const buffer = await getObjectBuffer(s3, bucket, key);

    if (entry?.md5Checksum) {
      const expected = Buffer.from(entry.md5Checksum, 'base64').toString('hex');
      const actual = crypto.createHash('md5').update(buffer).digest('hex');
      if (expected !== actual) {
        throw new Error(`MD5 no coincide para ${key}: esperado=${expected} actual=${actual}`);
      }
      md5Verified++;
    }

    const text = key.endsWith('.gz') ? zlib.gunzipSync(buffer).toString('utf8') : buffer.toString('utf8');
    const lines = text.split(/\r?\n/);
    let fileItems = 0;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parsed = JSON.parse(trimmed);
      const attrMap = extractAttributeMap(parsed);
      const item = unmarshall(attrMap);
      if (sampleAttributeNames === null) sampleAttributeNames = Object.keys(item);
      itemsRead++;
      fileItems++;
      addPrefixCount(expectedPrefixCounts, item.PK);
      currentBatch.push(item);
      if (currentBatch.length === 25) {
        batches.push(currentBatch);
        currentBatch = [];
      }
    }
    filesProcessed++;
    console.log(`[restore-ddb] Leído ${key} (${fileItems} ítems, md5 ${entry?.md5Checksum ? 'OK' : 'no-manifest'})`);
    if (entry?.itemCount !== undefined && Number(entry.itemCount) !== fileItems) {
      throw new Error(`Conteo de ítems no coincide en ${key}: manifest=${entry.itemCount}, leídos=${fileItems}`);
    }
  }
  if (currentBatch.length > 0) batches.push(currentBatch);

  console.log(
    `[restore-ddb] Total leído: ${itemsRead} ítems en ${filesProcessed} archivos | md5 verificados: ${md5Verified} | lotes: ${batches.length}`,
  );
  console.log(`[restore-ddb] Atributos de muestra (nombres): ${JSON.stringify(sampleAttributeNames)}`);
  console.log(`[restore-ddb] Distribución por prefijo PK (export): ${JSON.stringify(expectedPrefixCounts)}`);

  if (dryRun) {
    console.log('[restore-ddb] DRY-RUN completado; no se escribió en DynamoDB.');
    return;
  }

  const created = await ensureTargetTable(ddb, tableName, {
    createTable: Boolean(args['create-table']),
    allowExisting: Boolean(args['allow-existing']),
    allowProduction: Boolean(args['allow-production']),
  });
  console.log(`[restore-ddb] Tabla destino lista (${created ? 'creada' : 'existente'}).`);

  let written = 0;
  let batchIndex = 0;
  for (const batch of batches) {
    batchIndex++;
    await writeBatchWithRetry(doc, tableName, batch, `lote ${batchIndex}/${batches.length}`);
    written += batch.length;
    if (written % 100 === 0 || written === itemsRead) {
      console.log(`[restore-ddb] Escritos ${written}/${itemsRead}`);
    }
  }

  let verification = null;
  if (!skipVerify) {
    const target = await scanTargetCounts(doc, tableName);
    verification = {
      targetTotal: target.total,
      expectedTotal: itemsRead,
      targetPrefixCounts: target.counts,
      expectedPrefixCounts,
      matches: target.total === itemsRead && JSON.stringify(target.counts) === JSON.stringify(expectedPrefixCounts),
    };
    console.log(`[restore-ddb] Verificación destino: ${JSON.stringify(verification)}`);
    if (!verification.matches) {
      throw new Error('La verificación de conteos en la tabla destino no coincide con el export.');
    }
  }

  // 3) Verificación por muestreo: ítems del export vs tabla restaurada (y opcionalmente vs tabla de comparación)
  const verifySamples = Number(args['verify-samples'] || 20);
  const compareTable = typeof args['compare-table'] === 'string' ? args['compare-table'] : null;
  const allItems = batches.flat();
  const shuffledIdx = allItems.map((_, i) => i).sort(() => Math.random() - 0.5);
  const chosen = shuffledIdx.slice(0, Math.min(verifySamples, allItems.length)).map((i) => allItems[i]);
  let targetSampleMatches = 0;
  let compareSampleMatches = 0;
  let compareSampleMismatches = 0;
  for (const item of chosen) {
    const targetRes = await doc.send(
      new GetCommand({ TableName: tableName, Key: { PK: item.PK, SK: item.SK }, ConsistentRead: true }),
    );
    if (isDeepStrictEqual(targetRes.Item, item)) {
      targetSampleMatches++;
    } else {
      throw new Error(`Muestra restaurada no coincide con el export (PK=${pkPrefixOf(item.PK)}, SK=${item.SK})`);
    }
    if (compareTable) {
      const cmpRes = await doc.send(
        new GetCommand({ TableName: compareTable, Key: { PK: item.PK, SK: item.SK }, ConsistentRead: true }),
      );
      if (isDeepStrictEqual(cmpRes.Item, item)) compareSampleMatches++;
      else compareSampleMismatches++;
    }
  }
  console.log(
    `[restore-ddb] Muestras verificadas export==destino: ${targetSampleMatches}/${chosen.length}` +
      (compareTable
        ? ` | export==${compareTable}: ${compareSampleMatches}/${chosen.length} (drift posible en tabla viva: ${compareSampleMismatches})`
        : ''),
  );

  console.log(
    JSON.stringify(
      {
        restored: true,
        table: tableName,
        itemsRead,
        itemsWritten: written,
        filesProcessed,
        md5Verified,
        prefixCounts: expectedPrefixCounts,
        verification,
        sampleVerification: {
          samples: chosen.length,
          targetMatches: targetSampleMatches,
          ...(compareTable
            ? { compareTable, compareMatches: compareSampleMatches, compareMismatches: compareSampleMismatches }
            : {}),
        },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error('[restore-ddb] ERROR:', err?.message || err);
  process.exit(1);
});
