#!/usr/bin/env node
/**
 * Purga los destinos nuevos de una migración de cuenta AWS:
 *  - Tabla DynamoDB destino: borra todos los ítems por lotes de 25.
 *  - Bucket S3 de uploads destino: borra todas las versiones y delete markers.
 *
 * Salvaguardas:
 *  - --expected-account es obligatorio y se valida contra `aws sts get-caller-identity`.
 *  - --table y/o --uploads-bucket son obligatorios.
 *  - --dry-run solo cuenta objetos/ítems; para borrar se exige --confirm.
 *  - No restaura datos: después de purgar se ejecuta restore-dynamodb-export.js y aws s3 sync.
 *
 * Uso:
 *   node backend/scripts/purge-migration-targets.js --profile <perfil> --region us-east-1 \
 *     --expected-account <NEW_ACCOUNT> --table tienda-donapaty-table-production \
 *     --uploads-bucket tienda-donapaty-uploads-<NEW_ACCOUNT> --dry-run
 *
 *   (repetir sin --dry-run y con --confirm para borrar)
 */
'use strict';

const { execFileSync } = require('child_process');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, BatchWriteCommand } = require('@aws-sdk/lib-dynamodb');
const { S3Client, ListObjectVersionsCommand, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const { fromIni } = require('@aws-sdk/credential-provider-ini');

const MAX_PASADAS_TABLA = 50;
const MAX_INTENTOS_LOTE = 20;
const TAMANO_LOTE_DDB = 25;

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

function validarArgs(args) {
  if (args.help === true || args.h === true) {
    return { help: true };
  }

  const profile = typeof args.profile === 'string' ? args.profile : process.env.AWS_PROFILE || 'terra-profile';
  const region = typeof args.region === 'string' ? args.region : 'us-east-1';
  const expectedAccount = typeof args['expected-account'] === 'string' ? args['expected-account'].trim() : '';
  const table = typeof args.table === 'string' ? args.table.trim() : '';
  const uploadsBucket = typeof args['uploads-bucket'] === 'string' ? args['uploads-bucket'].trim() : '';
  const dryRun = args['dry-run'] === true;
  const confirm = args.confirm === true;

  if (!/^\d{12}$/.test(expectedAccount)) {
    throw new Error('Debes indicar --expected-account <cuenta AWS de 12 dígitos>.');
  }
  if (!table && !uploadsBucket) {
    throw new Error('Debes indicar al menos --table <nombre> o --uploads-bucket <nombre>.');
  }
  if (table && !/^[A-Za-z0-9_.-]{3,255}$/.test(table)) {
    throw new Error(`Nombre de tabla inválido: ${table}`);
  }
  if (uploadsBucket && !/^[a-z0-9][a-z0-9.-]{2,62}$/.test(uploadsBucket)) {
    throw new Error(`Nombre de bucket inválido: ${uploadsBucket}`);
  }
  if (!dryRun && !confirm) {
    throw new Error('Para borrar debes indicar --confirm explícitamente (o usar --dry-run).');
  }

  return { help: false, profile, region, expectedAccount, table, uploadsBucket, dryRun, confirm };
}

function imprimirAyuda() {
  console.log(
    [
      'Uso: node backend/scripts/purge-migration-targets.js --expected-account <id> [--table <tabla>] [--uploads-bucket <bucket>] [--profile <perfil>] [--region us-east-1] [--dry-run | --confirm]',
      '',
      'Borra todos los ítems de la tabla DynamoDB destino y/o todas las versiones del bucket S3 de uploads destino.',
      'Siempre valida la cuenta AWS activa contra --expected-account.',
      'Usa --dry-run primero para revisar cuántos ítems/objetos se borrarían.',
    ].join('\n'),
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function obtenerCuentaActual(profile, region) {
  const args = ['sts', 'get-caller-identity', '--query', 'Account', '--output', 'text', '--region', region];
  if (profile) args.push('--profile', profile);
  try {
    return execFileSync('aws', args, { encoding: 'utf8' }).trim();
  } catch (error) {
    const detalle = error instanceof Error ? error.message : String(error);
    throw new Error(`No se pudo verificar la cuenta AWS con 'aws sts get-caller-identity': ${detalle}`);
  }
}

async function contarTabla(doc, tableName) {
  let total = 0;
  let lastKey;
  do {
    const res = await doc.send(
      new ScanCommand({
        TableName: tableName,
        Select: 'COUNT',
        ConsistentRead: true,
        ExclusiveStartKey: lastKey,
      }),
    );
    total += res.Count || 0;
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return total;
}

async function listarClavesTabla(doc, tableName) {
  const claves = [];
  let lastKey;
  do {
    const res = await doc.send(
      new ScanCommand({
        TableName: tableName,
        ProjectionExpression: 'PK, SK',
        ConsistentRead: true,
        ExclusiveStartKey: lastKey,
      }),
    );
    for (const item of res.Items || []) {
      claves.push({ PK: item.PK, SK: item.SK });
    }
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return claves;
}

async function borrarLoteTabla(doc, tableName, claves, etiqueta) {
  let pendientes = claves.map((key) => ({ DeleteRequest: { Key: key } }));
  for (let intento = 1; intento <= MAX_INTENTOS_LOTE; intento++) {
    const res = await doc.send(
      new BatchWriteCommand({
        RequestItems: {
          [tableName]: pendientes,
        },
      }),
    );
    const sinProcesar = res.UnprocessedItems?.[tableName] || [];
    if (sinProcesar.length === 0) return;
    pendientes = sinProcesar;
    console.warn(`[purge] ${etiqueta}: ${pendientes.length} ítems sin procesar; reintento ${intento}`);
    await sleep(Math.min(2000, 100 * intento));
  }
  throw new Error(`[purge] ${etiqueta}: no se pudieron borrar ${pendientes.length} ítems tras reintentos`);
}

async function purgarTabla(doc, tableName, dryRun) {
  // Verifica que la tabla exista antes de reportar o borrar.
  const inicial = await contarTabla(doc, tableName);
  console.log(`[purge] Tabla ${tableName}: ${inicial} ítems actuales.`);
  if (dryRun) {
    return { table: tableName, dryRun: true, itemsActuales: inicial, deleted: 0 };
  }

  let borrados = 0;
  let pasadas = 0;
  while (pasadas < MAX_PASADAS_TABLA) {
    pasadas++;
    const claves = await listarClavesTabla(doc, tableName);
    if (claves.length === 0) break;
    for (let i = 0; i < claves.length; i += TAMANO_LOTE_DDB) {
      const lote = claves.slice(i, i + TAMANO_LOTE_DDB);
      await borrarLoteTabla(doc, tableName, lote, `tabla ${tableName} lote ${pasadas}.${i / TAMANO_LOTE_DDB + 1}`);
      borrados += lote.length;
    }
    console.log(`[purge] Tabla ${tableName}: pasada ${pasadas} completada (${borrados} ítems borrados).`);
  }

  const restantes = await contarTabla(doc, tableName);
  if (restantes !== 0) {
    throw new Error(`[purge] La tabla ${tableName} aún tiene ${restantes} ítems tras ${pasadas} pasadas.`);
  }
  return { table: tableName, dryRun: false, itemsBorrados: borrados, itemsRestantes: restantes, pasadas };
}

async function listarVersionesBucket(s3, bucket) {
  const objetos = [];
  let keyMarker;
  let versionIdMarker;
  do {
    const res = await s3.send(
      new ListObjectVersionsCommand({
        Bucket: bucket,
        KeyMarker: keyMarker,
        VersionIdMarker: versionIdMarker,
        MaxKeys: 1000,
      }),
    );
    for (const version of res.Versions || []) {
      objetos.push({ Key: version.Key, VersionId: version.VersionId });
    }
    for (const marker of res.DeleteMarkers || []) {
      objetos.push({ Key: marker.Key, VersionId: marker.VersionId });
    }
    if (res.IsTruncated) {
      keyMarker = res.NextKeyMarker;
      versionIdMarker = res.NextVersionIdMarker;
    } else {
      break;
    }
  } while (true);
  return objetos;
}

async function purgarBucket(s3, bucket, dryRun) {
  const inicial = await listarVersionesBucket(s3, bucket);
  console.log(`[purge] Bucket s3://${bucket}: ${inicial.length} objetos/versiones actuales.`);
  if (dryRun) {
    return { uploadsBucket: bucket, dryRun: true, objetosActuales: inicial.length, deleted: 0 };
  }

  let borrados = 0;
  let pasadas = 0;
  while (pasadas < 1000) {
    pasadas++;
    const res = await s3.send(new ListObjectVersionsCommand({ Bucket: bucket, MaxKeys: 1000 }));
    const objetos = [
      ...(res.Versions || []).map((version) => ({ Key: version.Key, VersionId: version.VersionId })),
      ...(res.DeleteMarkers || []).map((marker) => ({ Key: marker.Key, VersionId: marker.VersionId })),
    ];
    if (objetos.length === 0) break;
    for (let i = 0; i < objetos.length; i += 1000) {
      const lote = objetos.slice(i, i + 1000);
      const eliminado = await s3.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: lote, Quiet: true },
        }),
      );
      if (eliminado.Errors && eliminado.Errors.length > 0) {
        throw new Error(`[purge] Errores borrando en s3://${bucket}: ${JSON.stringify(eliminado.Errors.slice(0, 3))}`);
      }
      borrados += lote.length;
    }
    console.log(
      `[purge] Bucket s3://${bucket}: pasada ${pasadas} completada (${borrados} objetos/versiones borrados).`,
    );
  }

  const restantes = await listarVersionesBucket(s3, bucket);
  if (restantes.length !== 0) {
    throw new Error(`[purge] El bucket s3://${bucket} aún tiene ${restantes.length} objetos/versiones.`);
  }
  return {
    uploadsBucket: bucket,
    dryRun: false,
    objetosBorrados: borrados,
    objetosRestantes: restantes.length,
    pasadas,
  };
}

async function main() {
  const config = validarArgs(parseArgs(process.argv.slice(2)));
  if (config.help) {
    imprimirAyuda();
    return;
  }

  const cuentaActual = obtenerCuentaActual(config.profile, config.region);
  if (cuentaActual !== config.expectedAccount) {
    throw new Error(
      `Cuenta AWS activa (${cuentaActual || 'desconocida'}) no coincide con --expected-account (${config.expectedAccount}). Abortado sin borrar nada.`,
    );
  }

  console.log(
    `[purge] Cuenta verificada=${cuentaActual} | perfil=${config.profile} | región=${config.region} | modo=${config.dryRun ? 'DRY-RUN' : 'BORRADO CON --confirm'}`,
  );

  const credentials = fromIni({ profile: config.profile });
  const resultado = {
    account: cuentaActual,
    dryRun: config.dryRun,
    table: null,
    uploadsBucket: null,
  };

  if (config.table) {
    const ddb = new DynamoDBClient({ region: config.region, credentials });
    const doc = DynamoDBDocumentClient.from(ddb, {
      marshallOptions: { removeUndefinedValues: true, convertClassInstanceToMap: true },
      unmarshallOptions: { wrapNumbers: false },
    });
    resultado.table = await purgarTabla(doc, config.table, config.dryRun);
    ddb.destroy();
  }

  if (config.uploadsBucket) {
    const s3 = new S3Client({ region: config.region, credentials });
    resultado.uploadsBucket = await purgarBucket(s3, config.uploadsBucket, config.dryRun);
    s3.destroy();
  }

  console.log(JSON.stringify({ purgeMigrationTargets: resultado }, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[purge] ERROR:', err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  parseArgs,
  validarArgs,
  contarTabla,
  purgarTabla,
  purgarBucket,
  obtenerCuentaActual,
};
