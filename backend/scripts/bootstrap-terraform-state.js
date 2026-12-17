/**
 * Bootstrap idempotente del backend remoto de Terraform:
 * - Bucket S3 privado para estado (SSE-S3, BPA total, versionado, TLS obligatorio)
 * - Tabla DynamoDB PAY_PER_REQUEST con hash key LockID para locks de Terraform
 *
 * Uso:
 *   node backend/scripts/bootstrap-terraform-state.js \
 *     --profile terra-profile --region us-east-1 \
 *     --bucket tienda-donapaty-tfstate-293626296338 \
 *     --table tienda-donapaty-tfstate-lock
 */
'use strict';

const {
  S3Client,
  CreateBucketCommand,
  PutPublicAccessBlockCommand,
  PutBucketOwnershipControlsCommand,
  PutBucketEncryptionCommand,
  PutBucketVersioningCommand,
  PutBucketPolicyCommand,
} = require('@aws-sdk/client-s3');
const { DynamoDBClient, CreateTableCommand, DescribeTableCommand } = require('@aws-sdk/client-dynamodb');
const { fromIni } = require('@aws-sdk/credential-provider-ini');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

function esErrorExistente(error) {
  const nombre = error?.name || error?.Code || '';
  return (
    nombre === 'BucketAlreadyOwnedByYou' || nombre === 'BucketAlreadyExists' || nombre === 'ResourceInUseException'
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const profile = args.profile || process.env.AWS_PROFILE;
  const region = args.region || process.env.AWS_REGION || 'us-east-1';
  const bucket = args.bucket || 'tienda-donapaty-tfstate-293626296338';
  const table = args.table || 'tienda-donapaty-tfstate-lock';
  const dryRun = args['dry-run'] === 'true';

  if (!/^[a-z0-9][a-z0-9.-]{2,62}$/.test(bucket)) {
    throw new Error(`Nombre de bucket inválido: ${bucket}`);
  }
  if (!/^[A-Za-z0-9_.-]{3,255}$/.test(table)) {
    throw new Error(`Nombre de tabla inválido: ${table}`);
  }

  const credentials = profile ? fromIni({ profile }) : undefined;
  const s3 = new S3Client({ region, ...(credentials ? { credentials } : {}) });
  const dynamodb = new DynamoDBClient({ region, ...(credentials ? { credentials } : {}) });

  console.log(`Backend Terraform -> bucket=${bucket} tabla=${table} region=${region}`);
  if (dryRun) {
    console.log('Modo --dry-run: no se modificarán recursos.');
    return;
  }

  // Bucket S3
  try {
    await s3.send(
      new CreateBucketCommand({
        Bucket: bucket,
        ...(region !== 'us-east-1' ? { CreateBucketConfiguration: { LocationConstraint: region } } : {}),
      }),
    );
    console.log(`Bucket creado: ${bucket}`);
  } catch (error) {
    if (!esErrorExistente(error)) throw error;
    console.log(`Bucket ya existente: ${bucket}`);
  }

  await s3.send(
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

  await s3.send(
    new PutBucketOwnershipControlsCommand({
      Bucket: bucket,
      OwnershipControls: {
        Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }],
      },
    }),
  );

  await s3.send(
    new PutBucketEncryptionCommand({
      Bucket: bucket,
      ServerSideEncryptionConfiguration: {
        Rules: [
          {
            ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' },
            BucketKeyEnabled: true,
          },
        ],
      },
    }),
  );

  await s3.send(
    new PutBucketVersioningCommand({
      Bucket: bucket,
      VersioningConfiguration: { Status: 'Enabled' },
    }),
  );

  await s3.send(
    new PutBucketPolicyCommand({
      Bucket: bucket,
      Policy: JSON.stringify({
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
      }),
    }),
  );
  console.log('Bucket endurecido: BPA total, SSE-S3, versionado y TLS obligatorio.');

  // Tabla de locks DynamoDB
  try {
    await dynamodb.send(
      new CreateTableCommand({
        TableName: table,
        BillingMode: 'PAY_PER_REQUEST',
        KeySchema: [{ AttributeName: 'LockID', KeyType: 'HASH' }],
        AttributeDefinitions: [{ AttributeName: 'LockID', AttributeType: 'S' }],
      }),
    );
    console.log(`Tabla de lock creada: ${table}`);
  } catch (error) {
    if (!esErrorExistente(error)) throw error;
    console.log(`Tabla de lock ya existente: ${table}`);
  }

  for (let i = 0; i < 30; i += 1) {
    const res = await dynamodb.send(new DescribeTableCommand({ TableName: table }));
    if (res.Table?.TableStatus === 'ACTIVE') break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log('Backend remoto de Terraform listo.');
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Error en bootstrap del backend Terraform:', error?.message || error);
    process.exit(1);
  });
}
