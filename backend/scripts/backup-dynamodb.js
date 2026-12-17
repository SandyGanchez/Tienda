#!/usr/bin/env node
/**
 * Respaldo portable de DynamoDB:
 *  1) On-demand backup nativo (restauración rápida misma cuenta/región).
 *  2) Export completo a S3 en formato DYNAMODB_JSON (portable a cualquier cuenta/tabla).
 *  3) Manifiesto/evidencia en S3 (manifests/dynamodb-<ts>.json) y local (backups/evidence/).
 *
 * Uso:
 *   node backend/scripts/backup-dynamodb.js --profile terra-profile --region us-east-1 \
 *     --table tienda-donapaty-table-production --backup-bucket tienda-donapaty-backups-293626296338
 *
 * Para export portable programado sin backup on-demand nativo (solo export a S3):
 *   node backend/scripts/backup-dynamodb.js --profile terra-profile --region us-east-1 \
 *     --table tienda-donapaty-table-production --backup-bucket tienda-donapaty-backups-293626296338 --export-only
 */
'use strict';

const fs = require('fs');
const path = require('path');
const {
  DynamoDBClient,
  DescribeTableCommand,
  DescribeContinuousBackupsCommand,
  CreateBackupCommand,
  DescribeBackupCommand,
  ExportTableToPointInTimeCommand,
  DescribeExportCommand,
} = require('@aws-sdk/client-dynamodb');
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
  const iso = date.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  const d = iso.slice(0, 10).replace(/-/g, '');
  const t = iso.slice(11, 19).replace(/:/g, '');
  return `${d}-${t}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForBackup(ddb, backupArn, timeoutMs = 20 * 60 * 1000) {
  const started = Date.now();
  let lastStatus = '';
  while (Date.now() - started < timeoutMs) {
    const res = await ddb.send(new DescribeBackupCommand({ BackupArn: backupArn }));
    const details = res.BackupDescription?.BackupDetails;
    const status = details?.BackupStatus || 'UNKNOWN';
    if (status !== lastStatus) {
      console.log(`[backup-dynamodb] Backup ${backupArn} estado: ${status}`);
      lastStatus = status;
    }
    if (status === 'AVAILABLE') return details;
    if (status === 'FAILED' || status === 'DELETED') {
      throw new Error(`Backup falló con estado ${status}: ${JSON.stringify(res.BackupDescription)}`);
    }
    await sleep(5000);
  }
  throw new Error('Timeout esperando backup AVAILABLE');
}

async function waitForExport(ddb, exportArn, timeoutMs = 45 * 60 * 1000) {
  const started = Date.now();
  let lastStatus = '';
  while (Date.now() - started < timeoutMs) {
    const res = await ddb.send(new DescribeExportCommand({ ExportArn: exportArn }));
    const desc = res.ExportDescription;
    const status = desc?.ExportStatus || 'UNKNOWN';
    if (status !== lastStatus) {
      console.log(`[backup-dynamodb] Export ${exportArn} estado: ${status}`);
      lastStatus = status;
    }
    if (status === 'COMPLETED') return desc;
    if (status === 'FAILED') {
      throw new Error(`Export falló: ${desc?.FailureMessage || desc?.FailureCode || 'sin detalle'}`);
    }
    await sleep(5000);
  }
  throw new Error('Timeout esperando export COMPLETED');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const region = args.region || 'us-east-1';
  const profile = args.profile || 'terra-profile';
  const tableName = args.table || 'tienda-donapaty-table-production';
  const backupBucket = args['backup-bucket'] || 'tienda-donapaty-backups-293626296338';
  const timestamp = args.timestamp || utcTimestamp();
  const exportOnly = args['export-only'] === true;

  const credentials = profile ? fromIni({ profile }) : undefined;
  const ddb = new DynamoDBClient({ region, ...(credentials ? { credentials } : {}) });
  const s3 = new S3Client({ region, ...(credentials ? { credentials } : {}) });

  console.log(
    `[backup-dynamodb] Perfil=${profile} Región=${region} Tabla=${tableName} Bucket=${backupBucket} Timestamp=${timestamp}`,
  );

  const tableDesc = await ddb.send(new DescribeTableCommand({ TableName: tableName }));
  const table = tableDesc.Table;
  if (!table?.TableArn) throw new Error(`No se encontró la tabla ${tableName}`);
  console.log(`[backup-dynamodb] Tabla ACTIVE | ítems aprox: ${table.ItemCount} | bytes: ${table.TableSizeBytes}`);

  const backups = await ddb.send(new DescribeContinuousBackupsCommand({ TableName: tableName }));
  const pitrStatus = backups.ContinuousBackupsDescription?.PointInTimeRecoveryDescription?.PointInTimeRecoveryStatus;
  if (pitrStatus !== 'ENABLED') {
    throw new Error(`PITR no está ENABLED en ${tableName} (estado: ${pitrStatus}); requerido para export portable.`);
  }
  console.log('[backup-dynamodb] PITR habilitado.');

  // 1) On-demand backup nativo (opcional; omitir con --export-only para export programado)
  let backupDetails = null;
  let backupName = null;
  let backupArn = null;
  if (!exportOnly) {
    backupName = args['backup-name'] || `pre-hardening-${timestamp}`;
    console.log(`[backup-dynamodb] Creando backup on-demand: ${backupName}`);
    const createBackupRes = await ddb.send(new CreateBackupCommand({ TableName: tableName, BackupName: backupName }));
    backupArn = createBackupRes.BackupDetails?.BackupArn;
    if (!backupArn) throw new Error('CreateBackup no devolvió BackupArn');
    backupDetails = await waitForBackup(ddb, backupArn);
  } else {
    console.log('[backup-dynamodb] Modo --export-only: se omite backup on-demand nativo.');
  }

  // 2) Export portable a S3 (DynamoDB JSON)
  const exportPrefix = `dynamodb-exports/${timestamp}/`;
  console.log(`[backup-dynamodb] Exportando tabla a s3://${backupBucket}/${exportPrefix}`);
  const exportRes = await ddb.send(
    new ExportTableToPointInTimeCommand({
      TableArn: table.TableArn,
      S3Bucket: backupBucket,
      S3Prefix: exportPrefix,
      ExportFormat: 'DYNAMODB_JSON',
      S3SseAlgorithm: 'AES256',
    }),
  );
  const exportArn = exportRes.ExportDescription?.ExportArn;
  if (!exportArn) throw new Error('ExportTableToPointInTime no devolvió ExportArn');
  const exportDesc = await waitForExport(ddb, exportArn);

  const evidence = {
    type: 'dynamodb-backup',
    timestamp,
    region,
    tableName,
    tableArn: table.TableArn,
    tableItemCountAtStart: table.ItemCount,
    tableSizeBytesAtStart: table.TableSizeBytes,
    pitrStatus,
    onDemandBackup: exportOnly
      ? { skipped: true, reason: 'export_only' }
      : {
          backupName,
          backupArn,
          backupStatus: backupDetails.BackupStatus,
          backupCreationDateTime:
            backupDetails.BackupCreationDateTime?.toISOString?.() || backupDetails.BackupCreationDateTime,
          backupSizeBytes: backupDetails.BackupSizeBytes,
        },
    export: {
      exportArn,
      exportStatus: exportDesc.ExportStatus,
      exportFormat: exportDesc.ExportFormat,
      s3Bucket: exportDesc.S3Bucket,
      s3Prefix: exportDesc.S3Prefix,
      s3SseAlgorithm: exportDesc.S3SseAlgorithm,
      startTime: exportDesc.StartTime?.toISOString?.() || exportDesc.StartTime,
      endTime: exportDesc.EndTime?.toISOString?.() || exportDesc.EndTime,
      exportedItemCount: exportDesc.ExportStatistics?.ItemCount,
      exportedSizeBytes: exportDesc.ExportStatistics?.SizeBytes,
      failureCode: exportDesc.FailureCode || null,
      failureMessage: exportDesc.FailureMessage || null,
    },
  };

  // 3) Evidencia local + S3
  const evidenceDir = path.resolve(__dirname, '../../backups/evidence');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const localPath = path.join(evidenceDir, `dynamodb-${timestamp}.json`);
  fs.writeFileSync(localPath, JSON.stringify(evidence, null, 2), 'utf8');

  const manifestKey = `manifests/dynamodb-${timestamp}.json`;
  await s3.send(
    new PutObjectCommand({
      Bucket: backupBucket,
      Key: manifestKey,
      Body: JSON.stringify(evidence, null, 2),
      ContentType: 'application/json',
    }),
  );

  console.log(`[backup-dynamodb] Evidencia local: ${localPath}`);
  console.log(`[backup-dynamodb] Evidencia S3: s3://${backupBucket}/${manifestKey}`);
  console.log(JSON.stringify(evidence, null, 2));
}

main().catch((err) => {
  console.error('[backup-dynamodb] ERROR:', err?.message || err);
  process.exit(1);
});
