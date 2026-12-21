# Runbook — Migración de Tienda Doña Paty a otra cuenta de AWS

> Para onboarding, stack, herramientas y consolas ver [`docs/stack-proyecto.md`](stack-proyecto.md) y [`docs/plan-traspaso-proyecto.md`](plan-traspaso-proyecto.md).

- **Estado:** Plan revisado y listo para ejecutar (no ejecutado). Revisión 2026-12-19: incluye purga de destinos, respaldo total de llaves/secretos, bloqueo de API vieja, eliminación de cuenta anterior tras verificación y variables CI.
- **Base desplegada de referencia:** commit `f172c0a` · Lambda `1.0.0+488dd67` · frontend/OTA `20261220.022952` · APK v1.1.3 build 5 (incluye módulo `/clientes`).
- **Cuenta origen:** `293626296338` · Región `us-east-1`.
- **Supuesto:** ya existen respaldos portables de DynamoDB (`dynamodb-exports/<TS>/`), de uploads S3 (`uploads/<TS>/`) y de configuración/llaves (`config/<TS>/`, ver `docs/runbook-backups.md`). Si el respaldo está en otro bucket o en disco, conserva esa misma estructura antes de empezar.
- **Resultado esperado:** cuenta AWS nueva con toda la infraestructura creada por Terraform, datos restaurados, frontend/OTA y APK nuevos funcionando; cuenta anterior bloqueada para escrituras y eliminada por el dueño después de verificar el backend nuevo.

> **Importante:** este trámite cambia el dominio `*.cloudfront.net` de la aplicación. No es una migración transparente para los APK ya instalados. Lee la sección 0 completa antes de tocar AWS.

---

## 0. Decisiones y restricciones antes de empezar

### 0.1 El dominio CloudFront cambia (impacto obligatorio en APK/OTA)

Hoy el frontend, el APK y el `version.json` OTA tienen embebido `https://d1a6rub2w65qdc.cloudfront.net` (`src/environments/environment.prod.ts`, `environment.ts`, `scripts/package-ota.js`, `live-update.service.ts`). Al crear una distribución CloudFront en otra cuenta, AWS asigna un dominio nuevo `<nuevo-id>.cloudfront.net`.

Consecuencias:

- El APK actual (v1.1.3 build 5) seguirá apuntando a la cuenta anterior; **no puede actualizarse por OTA a la cuenta nueva**.
- Hay que publicar un **APK nuevo** con el dominio nuevo embebido (se propone `1.1.4` / build `6`) y una **OTA nueva** firmada para ese dominio.
- Todos los dispositivos deben instalar el APK nuevo durante la ventana de corte. La misma keystore release permite instalar encima del APK actual (mismo `applicationId` y firma); **no desinstalar** para conservar SQLite, sesión y cola local. Solo hay ~4 dispositivos (todos del dueño), por lo que la distribución manual es viable y controlable.
- El APK nuevo debe compilarse con el dominio nuevo embebido; la web nueva es otro origen, así que todos los usuarios web deberán iniciar sesión de nuevo y volver a conceder permisos de notificaciones aunque se reutilicen `JWT_SECRET`/`HASHIDS_SALT`.
- Si se quiere una URL estable para futuras migraciones o TLS 1.2+, hay que configurar un dominio propio con ACM/Route53 (la infraestructura Terraform actual no lo hace). Para esta migración se asume el dominio crudo de CloudFront; el dominio nuevo se descubre tras el primer `terraform apply` y se aplica en un segundo `terraform apply`.

### 0.2 Nombres globales de S3

Los buckets S3 son únicos a nivel global; la cuenta anterior posee `tienda-donapaty-frontend`, `tienda-donapaty-uploads` y `tienda-donapaty-backups-293626296338`. En la cuenta nueva hay que crear nombres nuevos, por ejemplo:

- `tienda-donapaty-frontend-<NEW_ACCOUNT>`
- `tienda-donapaty-uploads-<NEW_ACCOUNT>`
- `tienda-donapaty-backups-<NEW_ACCOUNT>`
- `tienda-donapaty-tfstate-<NEW_ACCOUNT>` (state remoto de Terraform)
- `tienda-donapaty-tfstate-lock` (tabla lock; los nombres de tabla DynamoDB sí son por cuenta/región)

El bucket de frontend anterior se excluye de respaldos porque el build es reproducible; no hace falta copiarlo.

### 0.3 El state de Terraform no se migra

No copies el `terraform.tfstate` de la cuenta anterior: contiene ARNs, cuentas y recursos de la cuenta vieja. En la cuenta nueva se crea un backend remoto nuevo (bucket versionado + tabla lock) con `backend/scripts/bootstrap-terraform-state.js` y se cambia `terraform/main.tf` para apuntar a ese bucket nuevo. El estado nuevo empieza vacío.

Recomendado para esta migración: hacer los cambios de configuración de cuenta nueva en una rama `migracion/aws-<NEW_ACCOUNT>` (no en `main`/`develop` de producción actual) hasta que el corte esté confirmado. Así la cuenta anterior sigue desplegable desde el commit/tag actual si hay que revertir. **Antes de crear la rama**, crear un tag de rollback sobre el commit de producción vigente (`git tag pre-migracion-aws-20261219 f172c0a` o el HEAD de `main` al iniciar) y archivar los `terraform/terraform.tfstate*` locales viejos (ver 3.2).

### 0.4 Llaves y secretos

- **Conservar sin rotar durante la migración:**
  - `backups/keys/ota-private.pem` y `src/environments/ota-public-key.ts` (deben seguir siendo la misma pareja; si se rota la llave OTA, el APK nuevo debe incluir la pública nueva).
  - `android/keystore/tienda-release.p12`, `android/keystore.properties` y credenciales de firma (misma firma para actualizar sobre v1.1.3).
  - `google_client_id` / `google_client_secret` y `backend/src/config/fcm-credentials.json` (proyecto Google/Firebase externo a AWS).
- **Rotar o reutilizar con decisión explícita:** `JWT_SECRET` y `HASHIDS_SALT` de `terraform/terraform.tfvars`. Rotarlos obliga a que todos inicien sesión de nuevo y cambia los IDs codificados con Hashids; si se reutilizan los de la cuenta anterior, la sesión del APK se conserva (mismo origen `https://app.donapaty.local`) y los IDs públicos se mantienen. En web el origen cambia, así que el re-login es obligatorio de todos modos. Nunca los imprimas en logs ni los subas a git.
- **Nuevas credenciales de despliegue:** crear un usuario/rol IAM en la cuenta nueva (por ejemplo perfil local `tienda-new`). No reutilizar access keys de `terra-iam` de la cuenta vieja.
- El backup cifrado `config/<TS>/` del bucket de backups contiene `.env`, `terraform.tfvars`, `terraform.tfstate*`, `fcm-credentials.json`, `android/app/google-services.json` y **todas las llaves de firma** (`backups/keys/ota-private.pem`, `backups/keys/tienda-release.p12`, `backups/keys/keystore-credentials.txt`, `android/keystore/tienda-release.p12`, `android/keystore.properties`). Verificar en el manifiesto `config-<TS>.json` que todos aparecen como `uploaded:true`; `backup-config.js` falla si falta un archivo crítico. Los archivos locales de configuración están ignorados por git.

### 0.5 Respaldos y ventana de datos

- El backup existente es una foto en el tiempo: **toda venta/pedido/cambio posterior se perdería** si se restaura sin tomar un backup final.
- Antes de congelar la tienda, verifica que no haya colas offline pendientes en dispositivos (`0 pendientes` en sincronización).
- Para el corte final, lo más seguro es congelar operaciones en la cuenta anterior, tomar un backup nuevo (`scripts/backup-all.ps1`) y restaurar ese backup final en la tabla/bucket nuevos vacíos. Si ya hiciste pruebas de restauración o validaciones en la tabla/bucket nuevos, **vacía ambos destinos antes del restore final** con `backend/scripts/purge-migration-targets.js --dry-run` y luego `--confirm` (ver Fase 5); el restore hace `Put` y no borra ítems que no estén en el export nuevo.
- El script de purga valida la cuenta activa contra `--expected-account`, borra la tabla por lotes y elimina todas las versiones/delete markers del bucket de uploads nuevo. No debe ejecutarse nunca contra la cuenta anterior (`293626296338`).

### 0.6 Fuera de alcance

- No se migran logs de CloudWatch, usuarios/roles IAM, distribution IDs, state de Terraform ni buckets de backups históricos de la cuenta anterior (se archivan/copian antes de eliminarla, ver 8.2).
- `ops_profile="basic"` (SNS/alarmas/AWS Budget) sigue pendiente por decisión del dueño; para esta migración usar `ops_profile = "free"` salvo indicación contraria.
- WAF y dominio personalizado/ACM no forman parte de la infraestructura actual.
- **Eliminación de cuenta anterior:** decisión del dueño = eliminarla **solo después** de verificar que el backend nuevo funciona correctamente, todos los dispositivos usan el APK/dominio nuevos y los respaldos/configuración fueron archivados en la cuenta nueva o en almacenamiento cifrado externo. Procedimiento obligatorio en 8.2.

---

## 1. Variables de trabajo

Usa estos placeholders en los comandos (PowerShell o bash equivalentes):

```powershell
$OLD_PROFILE        = "terra-profile"
$NEW_PROFILE        = "tienda-new"
$REGION             = "us-east-1"
$OLD_ACCOUNT        = "293626296338"
$NEW_ACCOUNT        = "<new-account-id>"
$OLD_BACKUP_BUCKET  = "tienda-donapaty-backups-293626296338"
$NEW_BACKUP_BUCKET  = "tienda-donapaty-backups-$NEW_ACCOUNT"
$NEW_FRONTEND_BUCKET = "tienda-donapaty-frontend-$NEW_ACCOUNT"
$NEW_UPLOADS_BUCKET  = "tienda-donapaty-uploads-$NEW_ACCOUNT"
$NEW_STATE_BUCKET    = "tienda-donapaty-tfstate-$NEW_ACCOUNT"
$BACKUP_TS          = "<YYYYMMDD-HHMMSS>"   # timestamp del backup a usar
$NEW_DOMAIN         = "<new-cloudfront-domain>" # se obtiene tras el primer apply
```

---

## 2. Fase 0 — Preparar la cuenta nueva y verificar respaldos

1. Configurar el perfil AWS de la cuenta nueva (IAM con permisos de despliegue/administrador durante la migración) y confirmar identidad:

```powershell
aws sts get-caller-identity --profile $NEW_PROFILE
# Debe responder Account = $NEW_ACCOUNT, no 293626296338
```

Permisos que necesitará ese perfil durante la migración: Terraform (S3, CloudFront, API Gateway, Lambda, IAM role/policy de Lambda, DynamoDB, CloudWatch Logs; SNS/Budget solo si se usa `ops_profile=basic`), operaciones de restore (`dynamodb:BatchWriteItem/Scan/GetItem/DescribeTable`) y lectura/escritura en los buckets nuevos de backups/uploads. Tras el corte, reducir a permisos operativos mínimos.

2. Verificar que el backup existe y es legible antes de tocar la cuenta vieja:

```powershell
aws s3 ls "s3://$OLD_BACKUP_BUCKET/dynamodb-exports/$BACKUP_TS/" --profile $OLD_PROFILE --region $REGION
aws s3 ls "s3://$OLD_BACKUP_BUCKET/uploads/$BACKUP_TS/" --profile $OLD_PROFILE --region $REGION
aws s3 ls "s3://$OLD_BACKUP_BUCKET/config/$BACKUP_TS/android/keystore/" --profile $OLD_PROFILE --region $REGION
aws s3 ls "s3://$OLD_BACKUP_BUCKET/config/$BACKUP_TS/backups/keys/" --profile $OLD_PROFILE --region $REGION
# Manifiestos de referencia (si están en local)
Get-Content "backups\evidence\dynamodb-$BACKUP_TS.json"
Get-Content "backups\evidence\uploads-$BACKUP_TS.json"
Get-Content "backups\evidence\config-$BACKUP_TS.json"
# Verificar que todo archivo crítico del manifiesto config quede como uploaded:true

# Si el backup de config es anterior a la inclusión de llaves de firma, generar uno nuevo ahora:
node backend/scripts/backup-config.js --profile $OLD_PROFILE --region $REGION --backup-bucket $OLD_BACKUP_BUCKET
```

3. Confirmar que tienes disponibles localmente (o recuperables del backup cifrado `config/$BACKUP_TS/`):
   - `backups/keys/ota-private.pem`
   - `backups/keys/tienda-release.p12`, `backups/keys/keystore-credentials.txt`
   - `android/keystore/tienda-release.p12` y `android/keystore.properties`
   - `android/app/google-services.json`
   - `backend/src/config/fcm-credentials.json`
   - Valores de `google_client_id`, `google_client_secret` y, si se decide reutilizar, `jwt_secret`/`hashids_salt`.

4. Instalar/verificar herramientas locales: Node.js 24+, Terraform 1.14.8 (versión de CI), AWS CLI, Java/Android SDK/Gradle y Google Chrome para las verificaciones.

---

## 3. Fase 1 — Infraestructura base en la cuenta nueva (Terraform)

### 3.1 Crear backend remoto nuevo

```powershell
node backend/scripts/bootstrap-terraform-state.js `
  --profile $NEW_PROFILE --region $REGION `
  --bucket $NEW_STATE_BUCKET `
  --table tienda-donapaty-tfstate-lock
```

El script crea (idempotente) el bucket de state con BPA total, SSE-S3, versionado y TLS obligatorio, y la tabla lock.

### 3.2 Apuntar Terraform a la cuenta nueva

En una rama de migración (no en producción):

1. Editar `terraform/main.tf` y cambiar el backend al bucket nuevo:

```hcl
backend "s3" {
  bucket         = "tienda-donapaty-tfstate-<NEW_ACCOUNT>"
  key            = "tienda-donapaty/terraform.tfstate"
  region         = "us-east-1"
  encrypt        = true
  dynamodb_table = "tienda-donapaty-tfstate-lock"
}
```

2. Crear `terraform/terraform.tfvars` nuevo a partir de `terraform/terraform.tfvars.example` (archivo ignorado por git) con:

```hcl
bucket_name          = "tienda-donapaty-frontend-<NEW_ACCOUNT>"
uploads_bucket_name  = "tienda-donapaty-uploads-<NEW_ACCOUNT>"
jwt_secret           = "<nuevo-o-reutilizado>"
hashids_salt         = "<nuevo-o-reutilizado>"
google_client_id     = "<client-id>"
google_client_secret = "<client-secret>"
ops_profile          = "free"
alert_email          = "<correo-del-dueno>"
# frontend_domain_name se deja temporalmente con su valor por defecto;
# se actualiza en el segundo apply cuando CloudFront ya existe (ver 3.4).
```

3. Archivar/retirar los archivos locales de state de la cuenta vieja antes de inicializar el backend nuevo (no migrar el state viejo):

   ```powershell
   $PreMigState = "backups\tfstate\pre-migracion-aws-<TS>"
   New-Item -ItemType Directory -Force -Path $PreMigState | Out-Null
   Move-Item -Force terraform\terraform.tfstate, terraform\terraform.tfstate.backup $PreMigState -ErrorAction SilentlyContinue
   ```

   Así `terraform init` no hereda nada y `backup-config.js` de la cuenta nueva no sube el state viejo a los respaldos nuevos. La copia queda en `backups/tfstate/` local (ignorado por git).

4. Asegurar que `backend/src/config/fcm-credentials.json` existe **antes** del apply (Terraform lo inyecta en `FCM_CREDENTIALS_JSON`). Si se restaura después, hay que volver a ejecutar `terraform apply`; verificar que la variable del Lambda no quede vacía.

5. Compilar el bundle Lambda antes del apply (Terraform lo empaqueta desde `backend/dist/index.js`):

```powershell
npm --prefix backend ci
npm --prefix backend run build:lambda
```

6. Inicializar el state nuevo (vacío, no migrar el state viejo):

```powershell
$env:AWS_PROFILE = $NEW_PROFILE
terraform -chdir=terraform init -reconfigure -input=false
terraform -chdir=terraform state list
# Debe listar vacío: el state nuevo no debe apuntar a recursos de la cuenta vieja
```

### 3.3 Primer apply (infraestructura base)

```powershell
terraform -chdir=terraform plan -out=plan-base.tfplan
# Revisar: solo altas (adds) en la cuenta nueva; ningún recurso de la cuenta vieja
terraform -chdir=terraform apply plan-base.tfplan
```

Esto crea buckets, DynamoDB (vacía), Lambda, API Gateway, CloudFront, OACs, policies, log group y alarmas según perfil (`free` no crea SNS/Budget). CloudFront puede tardar varios minutos en desplegar.

Obtener el dominio nuevo:

```powershell
$NEW_DOMAIN = terraform -chdir=terraform output -raw cloudfront_domain_name
$NEW_DOMAIN
```

### 3.4 Segundo apply (actualizar dominio nuevo en CORS/CSP/Lambda/S3)

El dominio de CloudFront se conoce recién al crear la distribución; Terraform usa `var.frontend_domain_name` para evitar un ciclo. Actualizar `terraform/terraform.tfvars`:

```hcl
frontend_domain_name = "<NEW_DOMAIN>"
```

Y volver a planificar/aplicar:

```powershell
terraform -chdir=terraform plan -out=plan-domain.tfplan
# Debe ser solo update in-place (API Gateway CORS, Lambda CLIENT_URL/UPLOADS_CDN_URL,
# S3 CORS, response headers policy/CSP). No debe haber destroys/replaces.
terraform -chdir=terraform apply plan-domain.tfplan
```

Verificar que el Lambda ahora tenga `CLIENT_URL` con el dominio nuevo, `UPLOADS_CDN_URL` con el dominio nuevo y que el bucket/uploads CORS permita `https://<NEW_DOMAIN>` y `https://app.donapaty.local` (origen nativo del APK).

Nota: la función Lambda queda creada pero sin datos hasta la fase 3; `/api/health` debe responder 200 con la versión del bundle.

---

## 4. Fase 2 — Restaurar datos en la cuenta nueva

### 4.1 Preparar bucket de backups nuevo

```powershell
node backend/scripts/setup-backup-bucket.js `
  --profile $NEW_PROFILE --region $REGION `
  --backup-bucket $NEW_BACKUP_BUCKET
```

### 4.2 Restaurar DynamoDB

1. Copiar el prefijo del export portable desde la cuenta vieja al bucket de backups nuevo (preservando la estructura; usar disco temporal local evita tocar políticas de la cuenta vieja):

```powershell
$tmpDdb = Join-Path $env:TEMP "tienda-ddb-$BACKUP_TS"
aws s3 sync "s3://$OLD_BACKUP_BUCKET/dynamodb-exports/$BACKUP_TS/" "$tmpDdb/" --profile $OLD_PROFILE --region $REGION
aws s3 sync "$tmpDdb/" "s3://$NEW_BACKUP_BUCKET/dynamodb-exports/$BACKUP_TS/" --profile $NEW_PROFILE --region $REGION
Remove-Item -Recurse -Force $tmpDdb
```

2. Hacer un `dry-run` con el perfil nuevo (verifica MD5, manifiesto y cuenta de ítems sin escribir):

```powershell
node backend/scripts/restore-dynamodb-export.js `
  --profile $NEW_PROFILE --region $REGION `
  --export-prefix "s3://$NEW_BACKUP_BUCKET/dynamodb-exports/$BACKUP_TS/" `
  --table tienda-donapaty-table-production --dry-run
```

3. Confirmar que la tabla nueva está vacía **y** que el perfil apunta a `$NEW_ACCOUNT` antes de usar el flag de producción:

```powershell
aws sts get-caller-identity --profile $NEW_PROFILE
aws dynamodb scan --profile $NEW_PROFILE --region $REGION `
  --table-name tienda-donapaty-table-production --select COUNT
# Debe devolver Count = 0 en la cuenta nueva
```

4. Restaurar en la tabla creada por Terraform (ya existe y está vacía; el script exige `--allow-existing` y, por el nombre de tabla, `--allow-production` explícito):

```powershell
node backend/scripts/restore-dynamodb-export.js `
  --profile $NEW_PROFILE --region $REGION `
  --export-prefix "s3://$NEW_BACKUP_BUCKET/dynamodb-exports/$BACKUP_TS/" `
  --table tienda-donapaty-table-production `
  --allow-existing --allow-production --verify-samples 20
```

El script verifica MD5 de cada archivo contra `manifest-files.json`, escribe por lotes de 25 con reintentos, verifica conteos por prefijo `PK` y muestras aleatorias contra el export. Anotar el JSON final de resumen (ítems leídos/escritos, conteos y muestras) como evidencia.

> **Advertencia:** si repites un restore sobre una tabla que ya tiene datos, los ítems que ya no estén en el export nuevo pueden quedar obsoletos. Para el corte final, restaura una sola vez sobre la tabla vacía, o vacía/recrea la tabla nueva antes de recargar.

### 4.3 Restaurar uploads S3 (imágenes, logos y comprobantes)

El backup contiene `s3://<OLD_BACKUP_BUCKET>/uploads/<TS>/...`; las claves deben quedar en la raíz del bucket nuevo (`uploads/productos/...`, `uploads/tienda/...`, `comprobantes/...`), **sin** el prefijo `uploads/<TS>/`.

Opción recomendada (copia server-side entre cuentas, conserva metadata/content-type): agregar temporalmente al bucket de backups viejo una bucket policy que permita al usuario/rol de despliegue nuevo leer solo el prefijo `uploads/<TS>/*`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ListRestorePrefix",
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::<NEW_ACCOUNT>:user/<deploy-user>" },
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::tienda-donapaty-backups-293626296338",
      "Condition": { "StringLike": { "s3:prefix": ["uploads/<TS>/*"] } }
    },
    {
      "Sid": "ReadRestorePrefix",
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::<NEW_ACCOUNT>:user/<deploy-user>" },
      "Action": ["s3:GetObject"],
      "Resource": "arn:aws:s3:::tienda-donapaty-backups-293626296338/uploads/<TS>/*"
    }
  ]
}
```

Y ejecutar con el perfil nuevo (lee origen por la policy y escribe en su propio bucket):

```powershell
aws s3 sync "s3://$OLD_BACKUP_BUCKET/uploads/$BACKUP_TS/" "s3://$NEW_UPLOADS_BUCKET/" `
  --profile $NEW_PROFILE --region $REGION --only-show-errors
```

Alternativa sin tocar políticas de la cuenta vieja (staging local; verificar content-type de imágenes/PDF al terminar):

```powershell
$tmpUploads = Join-Path $env:TEMP "tienda-uploads-$BACKUP_TS"
aws s3 sync "s3://$OLD_BACKUP_BUCKET/uploads/$BACKUP_TS/" "$tmpUploads/" --profile $OLD_PROFILE --region $REGION
aws s3 sync "$tmpUploads/" "s3://$NEW_UPLOADS_BUCKET/" --profile $NEW_PROFILE --region $REGION
Remove-Item -Recurse -Force $tmpUploads
```

Verificar contra el manifiesto `uploads-<TS>.json` (conteo de objetos y bytes; muestra SHA-256 de algunos):

```powershell
aws s3 ls "s3://$NEW_UPLOADS_BUCKET/" --recursive --summarize --profile $NEW_PROFILE --region $REGION
```

Quitar la bucket policy temporal de la cuenta vieja al terminar.

### 4.4 Configuración local y secretos

- Restaurar `backend/src/config/fcm-credentials.json` desde el backup cifrado `config/<TS>/backend/src/config/fcm-credentials.json` (o crearlo en Firebase Console si no está). Debe existir antes del `terraform apply` para que Lambda conserve `FCM_CREDENTIALS_JSON`; si se restaura después, repetir `terraform apply` y verificar la variable del Lambda.
- Verificar también las copias de llaves/credenciales restauradas desde `config/<TS>/`: `backups/keys/ota-private.pem`, `backups/keys/tienda-release.p12`, `backups/keys/keystore-credentials.txt`, `android/keystore/tienda-release.p12`, `android/keystore.properties` y `android/app/google-services.json`. Los deploys de frontend/APK fallarán si faltan.
- No copiar `terraform/terraform.tfvars` viejo tal cual: crear el nuevo con buckets/dominio nuevos y los secretos decididos. Si se necesitan valores de Google o `jwt_secret`, leerlos del backup local/manager; nunca imprimirlos en consola ni commitear.
- Verificar que `git status` no muestre secretos (`terraform.tfvars`, `backend/.env`, `fcm-credentials.json`, keystore, llaves privadas están ignorados).

---

## 5. Fase 3 — Actualizar código para el dominio nuevo y publicar artefactos

Cuando ya tengas `$NEW_DOMAIN`, actualizar en la rama de migración:

1. `src/environments/environment.prod.ts`:
   - `API_BASE_URL` nativo: `https://<NEW_DOMAIN>/api`
   - `CLOUDFRONT_URL`: `https://<NEW_DOMAIN>`
   - `UPLOADS_CDN_URL`: `https://<NEW_DOMAIN>`
2. `src/environments/environment.ts`: actualizar `CLOUDFRONT_URL` y `UPLOADS_CDN_URL` (dejar `API_BASE_URL` local de desarrollo).
3. `src/app/services/live-update.service.ts`: actualizar los fallbacks `CLOUDFRONT_BASE`, `apkUrl` y `apkWebUrl` si se mantienen; la fuente principal es `environment.CLOUDFRONT_URL`.
4. `scripts/package-ota.js`: el fallback de `CLOUDFRONT_URL` (deploy-frontend ya pasa el dominio desde Terraform; actualizar el fallback para evitar ejecuciones manuales con el dominio viejo).
5. `android/version.properties`: incrementar versión para el APK nuevo, por ejemplo `VERSION_NAME=1.1.4` y `VERSION_CODE=6`.
6. Opcional: actualizar URLs de ejemplo en README/docs; los clientes/scripts leen `terraform output` para buckets/distribución. No actualizar todavía los valores por defecto de `terraform/variables.tf` ni CI hasta confirmar el corte; hacerlo en el commit de sincronización post-migración (ver 8.1).
7. **Google Cloud / Firebase:** agregar `https://<NEW_DOMAIN>` como Authorized JavaScript origin del cliente OAuth web (`1021600656444-...apps.googleusercontent.com`); agregar también el dominio en Firebase Auth Authorized domains. El proyecto Firebase, `GOOGLE_CLIENT_ID/SECRET`, `fcm-credentials.json` y `google-services.json` no cambian. La app Android conserva `applicationId` y keystore, por lo que no requiere cliente Android nuevo.
8. La base desplegada actual ya incluye el módulo admin de **Clientes** (`/api/clientes` y vista `/clientes`); el APK `1.1.4` lo llevará embebido y se validará en el smoke.

Verificar y compilar:

```powershell
npm run verify
npm run build
```

Publicar frontend + OTA firmado en la cuenta nueva (usa la llave OTA restaurada y el dominio de Terraform):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/deploy-frontend.ps1 -Profile $NEW_PROFILE -Region $REGION
```

Publicar APK release nuevo (misma keystore release, dominio nuevo embebido):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/deploy-apk.ps1 -Profile $NEW_PROFILE -Region $REGION
```

Verificar artefactos publicados en el dominio nuevo:

```powershell
curl.exe -s "https://$NEW_DOMAIN/api/health"
curl.exe -s "https://$NEW_DOMAIN/updates/version.json"
curl.exe -I "https://$NEW_DOMAIN/downloads/tienda-donapaty.apk"
curl.exe -I "https://$NEW_DOMAIN/downloads/releases/tienda-donapaty-1.1.4-6.apk"
```

Comprobar en `version.json` que `apkVersion=1.1.4`, `apkVersionCode=6`, las URLs apuntan a `$NEW_DOMAIN` y la firma RSA-PSS-SHA256 + `sha256` del bundle son válidas. Revisar que `index.html` y el manifest se sirvan con headers de seguridad/CSP del dominio nuevo.

---

## 6. Fase 4 — Validación integral antes del corte

Con datos restaurados y artefactos desplegados (idealmente con la tienda todavía congelada o en ventana de mantenimiento):

1. **API y datos**
   - `GET https://<NEW_DOMAIN>/api/health` → `200` y versión esperada.
   - `GET https://<NEW_DOMAIN>/api/public/tienda` → nombre/logo/descripción; el logo debe cargar desde `https://<NEW_DOMAIN>/uploads/tienda/...`.
   - `GET https://<NEW_DOMAIN>/api/public/productos` legacy → arreglo con la misma cantidad de productos que el backup (p. ej. ~170).
   - `GET /api/public/productos?limit=16` → envelope con `items`, `nextCursor`, `hasMore`, `categorias` (primera página); siguiente página con `cursor` → `categorias: []` y productos nuevos.
   - Búsqueda `q` (con y sin acentos/términos), filtro `idCat` y orden consistente.
   - Imagen de producto: la URL debe responder `200` vía CloudFront `/uploads/productos/...`; acceso directo al bucket S3 debe dar `403`.
   - **Clientes:** con sesión de administrador, listar `/api/clientes` y la vista `/clientes`; verificar conteo contra el backup, búsqueda/filtros, edición de un cliente de prueba y que el saldo/límite se conserven.
2. **Autenticación y operación**
   - Login de empleado/cliente contra la tabla restaurada (probar credenciales válidas e inválidas). **No crear datos persistentes de prueba** (ventas, pedidos, clientes nuevos) salvo que se vayan a purgar antes del restore final; preferir operaciones de solo lectura o documentar cada dato creado.
   - Validar Google login con el origen nuevo (web) y en emulador Android; confirmar que la sesión del APK sobre build 5 se conserva al instalar 1.1.4 si se reutilizaron los secretos.
3. **Seguridad e infraestructura**
   - `curl -I` a `/` y `/index.html`: CSP, HSTS, X-Frame-Options, etc. con el dominio nuevo.
   - CORS de API Gateway/S3: `OPTIONS` desde `https://<NEW_DOMAIN>` y `https://app.donapaty.local`; orígenes ajenos rechazados.
   - DynamoDB: PITR `ENABLED`, deletion protection activa, tabla con ítems esperados.
   - Lambda: runtime `nodejs24.x`, variables con buckets/dominio nuevos, `FCM_CREDENTIALS_JSON` no vacío, logs JSON sin secretos.
   - Backups: ejecutar un respaldo manual en la cuenta nueva y verificar manifiestos (incluido que `config-<TS>.json` liste `uploaded:true` para keystore, credenciales de firma, llave OTA, FCM y Google Services):
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts/backup-all.ps1 `
       -Profile $NEW_PROFILE -Region $REGION `
       -BackupBucket $NEW_BACKUP_BUCKET `
       -TableName tienda-donapaty-table-production `
       -SourceBucket $NEW_UPLOADS_BUCKET
     ```
4. **Dispositivo/APK**
   - Instalar el APK `1.1.4` build `6` en emulador y en los dispositivos de prueba **encima de v1.1.3 build 5, sin desinstalar** (conservar SQLite/cola/sesión); validar también una instalación limpia.
   - Iniciar sesión, abrir catálogo, scroll infinito, búsqueda, filtro, agregar al carrito, abrir `/clientes` como admin y probar una operación controlada (sin dejar datos persistentes sin purgar).
   - Confirmar que el WebView usa `https://app.donapaty.local`, las API/imágenes van al dominio nuevo y no hay errores de CORS/certificado.
   - Confirmar que el APK nuevo acepta el OTA firmado de la cuenta nueva y que las notificaciones push siguen funcionando tras el login.

---

## 7. Fase 5 — Corte a producción

> Punto de no retorno: una vez que la primera venta/pedido se registra en la cuenta nueva, revertir a la cuenta vieja sin perder datos requiere un reverse-migration completo (no automatizado). Por eso el corte se hace en ventana congelada y con validación previa.

1. **Congelar la tienda anterior:** cerrar cajas/evitar nuevas ventas/pedidos, sincronizar colas offline (`0 pendientes`) y avisar al personal.
2. **Backup final en la cuenta anterior:** ejecutar `scripts/backup-all.ps1` y confirmar manifiestos (`dynamodb-<TS_FINAL>.json`, `uploads-<TS_FINAL>.json`, `config-<TS_FINAL>.json`) con todos los archivos críticos `uploaded:true` (incluidas llaves de firma y credenciales).
3. **Limpiar los destinos nuevos antes del restore final** (obligatorio si hubo restore de ensayo o cualquier prueba que haya creado ítems/objetos):
   ```powershell
   # Verificar identidad de la cuenta nueva antes de purgar
   aws sts get-caller-identity --profile $NEW_PROFILE

   # Simulación: cuenta ítems y objetos/versiones sin borrar
   node backend/scripts/purge-migration-targets.js `
     --profile $NEW_PROFILE --region $REGION `
     --expected-account $NEW_ACCOUNT `
     --table tienda-donapaty-table-production `
     --uploads-bucket $NEW_UPLOADS_BUCKET `
     --dry-run

   # Borrado real (solo con --confirm explícito)
   node backend/scripts/purge-migration-targets.js `
     --profile $NEW_PROFILE --region $REGION `
     --expected-account $NEW_ACCOUNT `
     --table tienda-donapaty-table-production `
     --uploads-bucket $NEW_UPLOADS_BUCKET `
     --confirm

   # Confirmar destinos vacíos
   aws dynamodb scan --profile $NEW_PROFILE --region $REGION `
     --table-name tienda-donapaty-table-production --select COUNT
   aws s3 ls "s3://$NEW_UPLOADS_BUCKET/" --recursive --profile $NEW_PROFILE --region $REGION
   ```
   La tabla debe responder `Count: 0` y el bucket no debe listar objetos.
4. **Restaurar el backup final en la cuenta nueva:**
   - Copiar los prefijos `dynamodb-exports/<TS_FINAL>/`, `uploads/<TS_FINAL>/` y `config/<TS_FINAL>/` del bucket de backups viejo al bucket de backups nuevo (staging local o policy temporal de lectura; ver Fase 2).
   - Ejecutar `restore-dynamodb-export.js` sobre la tabla vacía con `--allow-existing --allow-production --verify-samples 20` y anotar el JSON de verificación.
   - Sincronizar `uploads/<TS_FINAL>/` al bucket uploads nuevo con `--delete` (el bucket quedó vacío tras la purga):
     ```powershell
     aws s3 sync "$tmpUploads/" "s3://$NEW_UPLOADS_BUCKET/" --delete `
       --profile $NEW_PROFILE --region $REGION --only-show-errors
     ```
5. **Smoke final:** productos/cantidad, logo e imágenes, login inválido/válido, `/clientes`, health, manifest OTA/APK, versión Lambda y conteo de la tabla; si algo falla, **no abrir la tienda nueva** y volver a la vieja.
6. **Bloquear la API de la cuenta anterior** antes de abrir la nueva: deshabilitar el stage/ruta de API Gateway o poner concurrencia 0 al Lambda viejo (y si es posible deshabilitar el origen `/api/*`), conservando S3/DynamoDB viejos para consulta/rollback. Verificar en CloudWatch/API Gateway que no entren más invocaciones. Si el smoke falla, reactivar la API vieja para el rollback.
7. **Distribuir el APK nuevo y la URL nueva:**
   - Instalar el APK `1.1.4` build `6` en los ~4 dispositivos del dueño **sobre build 5, sin desinstalar** (conservar SQLite/sesión/cola local).
   - Compartir la nueva URL web y el APK release (`https://<NEW_DOMAIN>/downloads/tienda-donapaty.apk`).
   - Confirmar en cada dispositivo login, catálogo, `/clientes` y una operación controlada.
8. **Abrir la tienda nueva** y monitorear logs/errores de CloudWatch y API Gateway.

---

## 8. Fase 6 — Post-migración, rollback y retiro de la cuenta anterior

### 8.1 Inmediato

- Monitorear los primeros días: Lambda errors, 5xx de API Gateway, throttles, errores de CORS, imágenes 404, quejas de login/OTA y operaciones de Clientes.
- Actualizar en el repositorio la configuración de la cuenta nueva (backend de Terraform, `terraform.tfvars` local, dominios en environments/fallbacks, versión de APK, `terraform/variables.tf` defaults si aplica, docs) y **todos los secretos de GitHub Actions** para el job Terraform:
  - `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
  - `TF_VAR_jwt_secret`, `TF_VAR_google_client_id`, `TF_VAR_google_client_secret`, `TF_VAR_hashids_salt`
  - `TF_VAR_frontend_domain_name`, `TF_VAR_bucket_name`, `TF_VAR_uploads_bucket_name`, `TF_VAR_ops_profile`, `TF_VAR_alert_email`
  - `.github/workflows/ci.yml` ya expone estos cinco últimos con fallback a los valores actuales; al definir los secretos nuevos, el job Terraform de CI usará el state/backend nuevo. Sin actualizarlos, CI planearía contra el dominio/buckets viejos.
- Actualizar la documentación operativa con nueva cuenta, dominios, buckets, versión de OTA/APK y fecha del corte.
- Programar los respaldos periódicos con el perfil/bucket/tabla nuevos (Task Scheduler/cron) y validar un ciclo completo.

### 8.2 Verificación y eliminación de la cuenta anterior

> Decisión del dueño: la cuenta anterior se **elimina** después de verificar que el backend nuevo funciona correctamente y que todos los dispositivos usan el APK/dominio nuevos. Mientras la verificación esté en curso, la API vieja permanece bloqueada (Fase 5 paso 6) y sus datos/S3 se conservan sin escrituras.

Checklist obligatorio **antes** de borrar recursos de la cuenta anterior:

1. **Verificación funcional sostenida del backend nuevo:** varios días de operación real sin errores; monitoreo de CloudWatch/API Gateway, login, ventas, caja, catálogo, clientes, imágenes y OTA correctos.
2. **Dispositivos migrados:** confirmar que los ~4 dispositivos del dueño ya usan el APK `1.1.4` build `6` y la URL nueva; verificar en CloudWatch/API Gateway viejo **0 invocaciones** y que nadie apunta al dominio/API viejo.
3. **Archivar respaldos antes de borrar:** copiar del bucket de backups viejo al bucket de backups nuevo (o a un archivo cifrado externo) el backup final de DynamoDB, uploads, `config/` con llaves/credenciales y los manifiestos/históricos que se quieran conservar. Verificar conteos/bytes/checksums; considerar que el lifecycle del bucket nuevo expira `dynamodb-exports/` a 90 días, `uploads/` a 180 días y `config/` a 90 días, así que para retención mayor usar prefijo sin expiración, otro bucket o almacenamiento cifrado fuera de AWS. Mantener copia de keystore/OTA/secretos en gestor de contraseñas.
4. **Desactivar accesos viejos:** desactivar/eliminar access keys y usuarios IAM de despliegue de la cuenta anterior (incluido `terra-iam`) y confirmar que no queda automatización apuntando allí.
5. **Snapshot/evidencia final (opcional):** si se requiere archivo forense, exportar DynamoDB/evidencia final antes de cerrar.
6. **Eliminar recursos/cerrar cuenta anterior:** solo entonces apagar/eliminar recursos o cerrar la cuenta. Al hacerlo, el dominio CloudFront viejo, la API vieja y el APK descargable viejo dejan de existir; ningún dispositivo debe depender de ellos.
7. Si se reutilizó la misma `jwt_secret`/`hashids_salt` o credenciales de Google, evaluar rotarlas después del corte y coordinar el re-login web/APK.

### 8.3 Plan de rollback

| Momento                                                    | Acción de rollback                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Antes de congelar / validación falla                       | No tocar la cuenta anterior; descartar recursos nuevos o corregir Terraform y reintentar.                                                                                                                                                                                                                                |
| Corte en ventana congelada, antes de abrir la tienda nueva | Mantener la tienda vieja congelada; si la API vieja ya se bloqueó, reactivarla; corregir/restaurar de nuevo; no se perdió ninguna escritura porque no se abrió la nueva.                                                                                                                                                 |
| Después de abrir la tienda nueva y recibir escrituras      | **No** volver a la cuenta vieja sin migración inversa: exportar DynamoDB/S3 de la cuenta nueva, restaurar en la vieja y volver a cambiar APKs. Lo recomendable es no abrir hasta completar el smoke final.                                                                                                               |
| Rollback de APK en dispositivos                            | Mientras la cuenta vieja siga existiendo, el APK nuevo (mismo `applicationId` y firma) se puede reemplazar instalando el APK release v1.1.3 build 5 desde la URL vieja o copia local en `backups/releases/`. Si la cuenta vieja ya fue eliminada, el rollback solo puede ser a una versión que apunte a la cuenta nueva. |

---

## 9. Checklist resumida de ejecución

- [ ] Confirmar cuenta nueva, perfil IAM y `aws sts get-caller-identity`.
- [ ] Crear tag de rollback (`pre-migracion-aws-...`) sobre el commit de producción actual; archivar `terraform/terraform.tfstate*` viejos.
- [ ] Ejecutar `backup-all.ps1` y verificar backup DynamoDB/S3/config con todos los archivos críticos `uploaded:true` (OTA, keystore, credenciales, FCM, Google Services).
- [ ] Definir nombres nuevos de buckets y dominio nuevo provisional.
- [ ] Crear state bucket/lock nuevos y actualizar `terraform/main.tf` en rama de migración.
- [ ] Asegurar `backend/src/config/fcm-credentials.json` presente; crear `terraform.tfvars` nuevo y compilar `backend/dist/index.js`.
- [ ] Primer `terraform apply`; obtener `cloudfront_domain_name`.
- [ ] Actualizar `frontend_domain_name` y segundo `terraform apply` sin destroys.
- [ ] Restaurar DynamoDB en tabla vacía y verificar conteos/muestras.
- [ ] Copiar uploads S3 y verificar conteos/bytes/content-type.
- [ ] Verificar llaves/keystore/FCM/Google Services restaurados o presentes antes de desplegar.
- [ ] Actualizar environments/fallbacks/version APK y Google OAuth/Firebase origins.
- [ ] Desplegar frontend/OTA y APK en cuenta nueva; validar manifest, CSP/CORS, API, imágenes, `/clientes` y dispositivo (instalar sobre build 5 sin desinstalar).
- [ ] Congelar tienda vieja, backup final en cuenta vieja.
- [ ] Purgar destinos nuevos (`purge-migration-targets.js --dry-run` y `--confirm`), confirmar Count=0/bucket vacío y restaurar backup final.
- [ ] Smoke final, bloquear API vieja, distribuir nuevo APK/URL y abrir tienda nueva.
- [ ] Verificar backend nuevo en operación real; actualizar CI/secretos (`TF_VAR_*`)/docs/respaldos nuevos.
- [ ] Archivar respaldos de la cuenta vieja en la nueva o en almacenamiento cifrado externo y verificar 4 dispositivos/0 tráfico viejo.
- [ ] Desactivar IAM viejo y eliminar recursos/cerrar cuenta anterior solo tras completar la verificación.
