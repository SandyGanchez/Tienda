# Runbook — Respaldos y restauración (Fase 0)

> Fecha de creación: 2026-12-16
> Actualizado: 2026-12-19 (respaldo de llaves de firma y Google Services incluido en `backup-config.js`)
> Cuenta AWS: `293626296338` | Región: `us-east-1` | Perfil CLI: `terra-profile`
> Tabla DynamoDB: `tienda-donapaty-table-production`
> Bucket uploads: `tienda-donapaty-uploads`
> Bucket de backups: `tienda-donapaty-backups-293626296338`
>
> Para migrar toda la aplicación a otra cuenta AWS usando estos respaldos, ver [`docs/runbook-migracion-cuenta-aws.md`](runbook-migracion-cuenta-aws.md).

## Alcance

- **DynamoDB:** backup on-demand nativo (restauración rápida) + **export portable a S3** (`DYNAMODB_JSON`) restaurable a cualquier tabla/cuenta DynamoDB externa con `backend/scripts/restore-dynamodb-export.js`.
- **S3 uploads:** copia 1:1 server-side de `tienda-donapaty-uploads` (`productos/`, `tienda/`, `comprobantes/`) a `s3://tienda-donapaty-backups-293626296338/uploads/<timestamp>/` con manifiesto y verificación SHA-256 por muestreo. Nunca se usa `--delete` sobre el origen.
- **Configuración/secretos locales:** `backend/.env`, `terraform/terraform.tfvars`, `terraform/terraform.tfstate.backup`, `backend/src/config/fcm-credentials.json`, las llaves de firma (`backups/keys/ota-private.pem`, `backups/keys/tienda-release.p12`, `backups/keys/keystore-credentials.txt`, `android/keystore/tienda-release.p12`, `android/keystore.properties`) y `android/app/google-services.json` se suben cifrados en reposo (SSE-S3 AES256) bajo `config/<timestamp>/`, con manifiesto de hashes (no se imprimen contenidos). Los archivos críticos faltantes o vacíos hacen fallar el respaldo por defecto. Los archivos locales vacíos (p. ej. `terraform/terraform.tfstate` tras migrar al state remoto) se omiten; el state remoto vive en `s3://tienda-donapaty-tfstate-293626296338` con SSE-S3, BPA, TLS obligatorio y **versionado activo** (protege el historial).
- **Bucket de frontend:** **excluido** del respaldo y sin versionado (decisión del dueño: es un build reproducible).

## Seguridad y coste del bucket de backups

Configurado por `backend/scripts/setup-backup-bucket.js` (idempotente):

- Block Public Access total, Object Ownership `BucketOwnerEnforced`, SSE-S3 (AES256, sin KMS CMK), política que deniega tráfico sin TLS.
- Sin versionado (los respaldos van a prefijos con timestamp).
- Lifecycle: `uploads/` 180 días, `dynamodb-exports/` 90 días, `config/` 90 días, `manifests/` 365 días; aborta multipart incompletos a los 7 días.
- Estructura:
  - `dynamodb-exports/<timestamp>/AWSDynamoDB/.../data/*.json.gz` + manifiestos de export.
  - `uploads/<timestamp>/<key original>`
  - `config/<timestamp>/<ruta relativa>`
  - `manifests/dynamodb-<timestamp>.json`, `manifests/uploads-<timestamp>.json`, `manifests/config-<timestamp>.json`

## Procedimiento: crear/verificar bucket de backups

```powershell
node backend/scripts/setup-backup-bucket.js --profile terra-profile --region us-east-1 --backup-bucket tienda-donapaty-backups-293626296338
```

## Procedimiento: respaldo completo (recomendado)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/backup-all.ps1
# o con parámetros:
powershell -ExecutionPolicy Bypass -File scripts/backup-all.ps1 -Profile terra-profile -Region us-east-1 -BackupBucket tienda-donapaty-backups-293626296338 -SetupBucket
```

El orquestador ejecuta en orden y **aborta si cualquiera falla**:

1. `node backend/scripts/backup-dynamodb.js --profile <p> --region <r> --table tienda-donapaty-table-production --backup-bucket <b> --timestamp <ts>`
   - Verifica PITR `ENABLED`.
   - Crea backup on-demand y espera `AVAILABLE`.
   - Ejecuta `ExportTableToPointInTime` (`DYNAMODB_JSON`, `AES256`) y espera `COMPLETED`.
   - Guarda evidencia local en `backups/evidence/dynamodb-<ts>.json` y en `s3://<bucket>/manifests/dynamodb-<ts>.json`.
2. `node backend/scripts/backup-s3-uploads.js --profile <p> --region <r> --source-bucket tienda-donapaty-uploads --backup-bucket <b> --timestamp <ts> --verify-samples 10`
   - Lista objetos origen, copia server-side con `CopyObject`, lista destino y compara conteo/bytes.
   - Verifica SHA-256 de 10 objetos aleatorios origen vs destino.
   - Manifiesto local `backups/evidence/uploads-<ts>.json` + `s3://<bucket>/manifests/uploads-<ts>.json`.
3. `node backend/scripts/backup-config.js --profile <p> --region <r> --backup-bucket <b> --timestamp <ts>`
   - Sube los archivos de configuración/secretos y llaves de firma (backend/Terraform/Firebase/keystore/OTA) y registra hashes.
   - Falla si falta o está vacío alguno de los archivos críticos del respaldo por defecto.

> Los comandos individuales aceptan `--timestamp YYYYMMDD-HHMMSS` (UTC) para compartir el mismo timestamp entre respaldos.

## Programación portable $0 (sin AWS Backup de pago)

El respaldo portable se puede programar localmente con el Programador de tareas de Windows apuntando a `scripts/backup-all.ps1`, o en cron usando `backend/scripts/backup-dynamodb.js --export-only` (solo export portable `DYNAMODB_JSON` a S3, sin backup on-demand nativo) + uploads/config. Ejemplo de tarea diaria 02:00 UTC con perfil `terra-profile`:

```powershell
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PWD\scripts\backup-all.ps1`" -Profile terra-profile -Region us-east-1"
$trigger = New-ScheduledTaskTrigger -Daily -At 2:00AM
Register-ScheduledTask -TaskName "Tienda-Donapaty-Backup-Diario" -Action $action -Trigger $trigger -Description "Export portable DynamoDB + uploads S3 (sin AWS Backup)"
```

- La tarea usa las credenciales AWS del usuario/perfil del host; no guardes secretos en el script.
- En Linux/macOS con cron (export portable `$0` sin backup on-demand): `0 2 * * * cd /ruta/Tienda && AWS_PROFILE=terra-profile node backend/scripts/backup-dynamodb.js --profile terra-profile --region us-east-1 --export-only && AWS_PROFILE=terra-profile node backend/scripts/backup-s3-uploads.js --profile terra-profile --region us-east-1 && node backend/scripts/backup-config.js --profile terra-profile --region us-east-1`.
- PITR de DynamoDB (35 días) se mantiene habilitado; el export `DYNAMODB_JSON` a S3 es el respaldo portable. No se usa AWS Backup (servicio de pago) ni se versiona el bucket de frontend.
- Tras aplicar Fase 6, ejecutar un respaldo manual adicional y verificar que el manifiesto quede en `s3://tienda-donapaty-backups-293626296338/manifests/`.

## Procedimiento: restauración portable (DynamoDB externa y misma cuenta)

`restore-dynamodb-export.js` crea la tabla destino con el esquema Single-Table (`PK`/`SK` + `GSI1PK`/`GSI1SK` + `GSI2PK`/`GSI2SK`, `PAY_PER_REQUEST`), verifica MD5 de cada `.json.gz` contra `manifest-files.json`, escribe por lotes de 25 con reintentos de `UnprocessedItems`, y verifica conteos por prefijo de `PK` y muestras aleatorias (20 por defecto).

```powershell
# 1) Simulación sin escribir (recomendado antes de restaurar)
node backend/scripts/restore-dynamodb-export.js `
  --profile terra-profile --region us-east-1 `
  --export-prefix s3://tienda-donapaty-backups-293626296338/dynamodb-exports/20261216-203145/ `
  --table tienda-restore-test --dry-run

# 2) Restaurar a una tabla NUEVA (crea la tabla) y comparar muestras contra producción solo lectura
node backend/scripts/restore-dynamodb-export.js `
  --profile terra-profile --region us-east-1 `
  --export-prefix s3://tienda-donapaty-backups-293626296338/dynamodb-exports/20261216-203145/ `
  --table tienda-restore-test-<ts> --create-table `
  --compare-table tienda-donapaty-table-production --verify-samples 20
```

Salvaguardas:

- Si la tabla destino ya existe, el script **exige `--allow-existing`** explícito.
- Si la tabla destino es `tienda-donapaty-table-production`, **rechaza** salvo `--allow-production` (nunca usar en operación normal).
- Opciones: `--skip-verify` (solo si la tabla es grande y no se desea Scan de verificación), `--verify-samples N`.

### Restaurar en una cuenta/región DynamoDB externa

1. Copiar el prefijo del export (`dynamodb-exports/<ts>/`) a un bucket accesible por la cuenta destino (o dar permiso de lectura S3 al perfil destino).
2. Ejecutar el script con el perfil/región destino y `--table` de la tabla externa:
   ```powershell
   node backend/scripts/restore-dynamodb-export.js --profile <perfil-externo> --region <region-destino> `
     --export-prefix s3://<bucket-accesible>/dynamodb-exports/<ts>/ --table <tabla-destino> --create-table
   ```
3. Nota: el export en S3 se conserva en `us-east-1`; para copiarlo a otra cuenta/región usar `aws s3 sync` entre cuentas o bucket policy de lectura restringida.

### Restauración rápida con backup on-demand nativo (misma cuenta/región)

```powershell
aws dynamodb restore-table-from-backup `
  --target-table-name tienda-restore-native-<ts> `
  --backup-arn <BackupArn del manifiesto dynamodb-<ts>.json> `
  --billing-mode PAY_PER_REQUEST `
  --profile terra-profile --region us-east-1
```

## Limpieza posterior al restore drill

```powershell
aws dynamodb delete-table --table-name tienda-restore-test-<ts> --profile terra-profile --region us-east-1
```

Eliminar también cualquier archivo de muestra descargado localmente que contenga datos de producción (no dejar JSON/gz de producción en `backups/evidence/`).

Para vaciar por completo una tabla/bucket de la cuenta nueva de una migración antes de un restore final, usar `backend/scripts/purge-migration-targets.js` (valida `--expected-account`, soporta `--dry-run` y exige `--confirm`); ver `docs/runbook-migracion-cuenta-aws.md` Fase 5.

## Evidencia del drill — 2026-12-16 (Fase 0)

| Elemento         | Resultado                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Timestamp UTC    | `20261216-203145`                                                                                                                                                                    |
| Backup on-demand | `pre-hardening-20261216-203145` — `AVAILABLE`                                                                                                                                        |
| Backup ARN       | `arn:aws:dynamodb:us-east-1:293626296338:table/tienda-donapaty-table-production/backup/01797453109323-d22e5bba`                                                                      |
| Export ARN       | `arn:aws:dynamodb:us-east-1:293626296338:table/tienda-donapaty-table-production/export/01797453109854-e75ea40e`                                                                      |
| Export estado    | `COMPLETED` (4 archivos `.json.gz`, MD5 4/4 OK)                                                                                                                                      |
| Conteo export    | 416 ítems (`UNIQUE_GOOGLE`: 7, `EMP`: 17, `IDEMP`: 23, `CLI`: 27, `UNIQUE_EMAIL`: 14, `QR`: 5, `SUC`: 309, `COUNTERS`: 14)                                                           |
| Export duración  | ~2 min 05 s (141,769 bytes)                                                                                                                                                          |
| Uploads S3       | 180 objetos / 324,007,990 bytes origen = destino; 10/10 muestras SHA-256 OK                                                                                                          |
| Config/secretos  | 5 archivos subidos con SHA-256 registrado                                                                                                                                            |
| Restore drill    | Tabla `tienda-restore-test-20261216-203145` creada: 416/416 ítems, conteos por prefijo idénticos, muestras export==destino 20/20, export==producción 20/20; tabla temporal eliminada |
| Evidencia local  | `backups/evidence/{dynamodb,uploads,config}-20261216-203145.json` y `manifest-{summary,files}-20261216-203145.json`                                                                  |
| Evidencia S3     | `s3://tienda-donapaty-backups-293626296338/manifests/{dynamodb,uploads,config}-20261216-203145.json`                                                                                 |

RTO/RPO observados en el drill: RPO = punto del export (PITR 35 días disponible); RTO de restauración completa a tabla nueva en el orden de segundos para el tamaño actual de la tabla.

## Pendientes/notas de seguridad

- Los respaldos locales antiguos en `backups/dynamodb/` y `backups/s3-uploads/` (PII y hashes en disco sin cifrar) fueron eliminados en Fase 7. Se conservan solo `backups/keys/`, `backups/tfstate/`, `backups/releases/` y `backups/evidence/`; no subir estos directorios a git (`backups/` está ignorado).
- El backup de `config/` contiene secretos (`.env`, `tfvars`, `tfstate`, credenciales FCM y llaves de firma APK/OTA/Google Services): bucket privado y expiración a 90 días; conservar copia en gestor de contraseñas fuera de AWS para retención mayor.
- **Recordatorio Fase 4/6:** rotar manualmente `JWT_SECRET` y `HASHIDS_SALT` (hoy activos desde los defaults de `terraform/variables.tf` en el repo) y aplicar el plan de Fase 6; FCM sigue local por decisión del dueño (sin SSM por ahora). El state de Terraform es remoto y versionado (S3) con lock DynamoDB; ver `docs/adr/0006-terraform-remoto-cloudfront-api-y-ops.md`.
- PITR de DynamoDB permanece habilitado (35 días) y `deletion_protection_enabled = true` en Terraform (pendiente de aplicar).
