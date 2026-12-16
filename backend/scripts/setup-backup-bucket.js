#!/usr/bin/env node
/**
 * Configura (idempotentemente) el bucket privado de respaldos de Tienda Doña Paty.
 * Coste fijo $0: SSE-S3 (AES256), sin KMS CMK, sin versionado adicional.
 *
 * Uso:
 *   node backend/scripts/setup-backup-bucket.js --profile terra-profile --region us-east-1 --backup-bucket tienda-donapaty-backups-293626296338
 */
'use strict';

const {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutPublicAccessBlockCommand,
  PutBucketOwnershipControlsCommand,
  PutBucketEncryptionCommand,
  PutBucketPolicyCommand,
  PutBucketLifecycleConfigurationCommand,
  GetBucketVersioningCommand,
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

function makeClient(region, profile) {
  return new S3Client({
    region,
    ...(profile ? { credentials: fromIni({ profile }) } : {}),
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function bucketExists(client, bucket) {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return true;
  } catch (err) {
    const status = err?.$metadata?.httpStatusCode;
    if (status === 404 || err?.name === 'NotFound' || err?.name === 'NoSuchBucket') return false;
    throw err;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const region = args.region || 'us-east-1';
  const profile = args.profile || 'terra-profile';
  const bucket = args['backup-bucket'] || 'tienda-donapaty-backups-293626296338';

  const client = makeClient(region, profile);

  console.log(`[setup-backup-bucket] Región: ${region} | Perfil: ${profile} | Bucket: ${bucket}`);

  const exists = await bucketExists(client, bucket);
  if (!exists) {
    console.log('[setup-backup-bucket] Bucket no existe, creándolo...');
    const createInput = { Bucket: bucket };
    if (region !== 'us-east-1') {
      createInput.CreateBucketConfiguration = { LocationConstraint: region };
    }
    await client.send(new CreateBucketCommand(createInput));
    console.log('[setup-backup-bucket] Bucket creado.');
  } else {
    console.log('[setup-backup-bucket] Bucket ya existe; se reaplicará configuración.');
  }

  // Bloqueo total de acceso público (incluye ACLs y políticas públicas)
  await client.send(
    new PutPublicAccessBlockCommand({
      Bucket: bucket,
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        IgnorePublicAcls: true,
        BlockPublicPolicy: true,
        RestrictPublicBuckets: true,
      },
    }),
  );

  // Propiedad forzada del bucket (sin ACLs)
  await client.send(
    new PutBucketOwnershipControlsCommand({
      Bucket: bucket,
      OwnershipControls: {
        Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }],
      },
    }),
  );

  // Cifrado por defecto SSE-S3 (AES256), sin coste adicional de KMS CMK
  await client.send(
    new PutBucketEncryptionCommand({
      Bucket: bucket,
      ServerSideEncryptionConfiguration: {
        Rules: [
          {
            ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' },
            BucketKeyEnabled: false,
          },
        ],
      },
    }),
  );

  // Política: denegar todo tráfico sin TLS
  const policy = {
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'DenyInsecureTransport',
        Effect: 'Deny',
        Principal: '*',
        Action: 's3:*',
        Resource: [`arn:aws:s3:::${bucket}`, `arn:aws:s3:::${bucket}/*`],
        Condition: { Bool: { 'aws:SecureTransport': 'false' } },
      },
    ],
  };
  await client.send(
    new PutBucketPolicyCommand({
      Bucket: bucket,
      Policy: JSON.stringify(policy),
    }),
  );

  // Lifecycle: limpieza de multipart y retención de respaldos (coste controlado)
  await client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: bucket,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: 'abort-incomplete-multipart',
            Status: 'Enabled',
            Filter: { Prefix: '' },
            AbortIncompleteMultipartUpload: { DaysAfterInitiation: 7 },
          },
          {
            ID: 'expire-uploads-backups',
            Status: 'Enabled',
            Filter: { Prefix: 'uploads/' },
            Expiration: { Days: 180 },
          },
          {
            ID: 'expire-dynamodb-exports',
            Status: 'Enabled',
            Filter: { Prefix: 'dynamodb-exports/' },
            Expiration: { Days: 90 },
          },
          {
            ID: 'expire-config-backups',
            Status: 'Enabled',
            Filter: { Prefix: 'config/' },
            Expiration: { Days: 90 },
          },
          {
            ID: 'expire-manifests',
            Status: 'Enabled',
            Filter: { Prefix: 'manifests/' },
            Expiration: { Days: 365 },
          },
        ],
      },
    }),
  );

  await sleep(300);
  const versioning = await client.send(new GetBucketVersioningCommand({ Bucket: bucket }));

  console.log(
    JSON.stringify(
      {
        bucket,
        region,
        privateAccessBlock: true,
        ownership: 'BucketOwnerEnforced',
        encryption: 'AES256',
        denyInsecureTransport: true,
        lifecycle: {
          'uploads/': '180d',
          'dynamodb-exports/': '90d',
          'config/': '90d',
          'manifests/': '365d',
        },
        versioningStatus: versioning.Status || 'Unversioned',
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error('[setup-backup-bucket] ERROR:', err?.message || err);
  process.exit(1);
});
