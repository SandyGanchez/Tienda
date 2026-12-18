# Runbook — Migración de Tienda Doña Paty a otra cuenta de AWS

- **Estado:** Plan listo para ejecutar (no ejecutado).
- **Cuenta origen:** `293626296338` · Región `us-east-1`.
- **Supuesto:** ya existen respaldos portables de DynamoDB (`dynamodb-exports/<TS>/`) y de uploads S3 (`uploads/<TS>/`) según `docs/runbook-backups.md`. Si el respaldo está en otro bucket o en disco, conserva esa misma estructura antes de empezar.
- **Resultado esperado:** cuenta AWS nueva con toda la infraestructura creada por Terraform, datos restaurados, frontend/OTA y APK nuevos funcionando, y cuenta anterior conservada temporalmente para rollback.

> **Importante:** este trámite cambia el dominio `*.cloudfront.net` de la aplicación. No es una migración transparente para los APK ya instalados. Lee la sección 0 completa antes de tocar AWS.

---

## 0. Decisiones y restricciones antes de empezar

### 0.1 El dominio CloudFront cambia (impacto obligatorio en APK/OTA)

Hoy el frontend, el APK y el `version.json` OTA tienen embebido `https://d1a6rub2w65qdc.cloudfront.net` (`src/environments/environment.prod.ts`, `environment.ts`, `scripts/package-ota.js`, `live-update.service.ts`). Al crear una distribución CloudFront en otra cuenta, AWS asigna un dominio nuevo `<nuevo-id>.cloudfront.net`.

Consecuencias:

- El APK actual (v1.1.3 build 5) seguirá apuntando a la cuenta anterior; **no puede actualizarse por OTA a la cuenta nueva**.
- Hay que publicar un **APK nuevo** con el dominio nuevo embebido (se propone `1.1.4` / build `6`) y una **OTA nueva** firmada para ese dominio.
- Todos los dispositivos deben instalar el APK nuevo durante la ventana de corte. La misma keystore release permite instalar encima del APK actual (mismo `applicationId` y firma); no se requiere desinstalar.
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

Recomendado para esta migración: hacer los cambios de configuración de cuenta nueva en una rama `migracion/aws-<NEW_ACCOUNT>` (no en `main`/`develop` de producción actual) hasta que el corte esté confirmado. Así la cuenta anterior sigue desplegable desde el commit/tag actual si hay que revertir.

### 0.4 Llaves y secretos

- **Conservar sin rotar durante la migración:**
  - `backups/keys/ota-private.pem` y `src/environments/ota-public-key.ts` (deben seguir siendo la misma pareja; si se rota la llave OTA, el APK nuevo debe incluir la pública nueva).
  - `android/keystore/tienda-release.p12`, `android/keystore.properties` y credenciales de firma (misma firma para actualizar sobre v1.1.3).
  - `google_client_id` / `google_client_secret` y `backend/src/config/fcm-credentials.json` (proyecto Google/Firebase externo a AWS).
- **Rotar o reutilizar con decisión explícita:** `JWT_SECRET` y `HASHIDS_SALT` de `terraform/terraform.tfvars`. Rotarlos obliga a que todos inicien sesión de nuevo y cambia los IDs codificados con Hashids; si se reutilizan los de la cuenta anterior, las sesiones existentes y IDs públicos se mantienen. Nunca los imprimas en logs ni los subas a git.
- **Nuevas credenciales de despliegue:** crear un usuario/rol IAM en la cuenta nueva (por ejemplo perfil local `tienda-new`). No reutilizar access keys de `terra-iam` de la cuenta vieja.
- El backup cifrado `config/<TS>/` del bucket de backups contiene `.env`, `terraform.tfvars`, `terraform.tfstate*` y `fcm-credentials.json`. Los archivos locales de configuración están ignorados por git.

### 0.5 Respaldos y ventana de datos

- El backup existente es una foto en el tiempo: **toda venta/pedido/cambio posterior se perdería** si se restaura sin tomar un backup final.
- Antes de congelar la tienda, verifica que no haya colas offline pendientes en dispositivos (`0 pendientes` en sincronización).
- Para el corte final, lo más seguro es congelar operaciones en la cuenta anterior, tomar un backup nuevo (`scripts/backup-all.ps1`) y restaurar ese backup final en la tabla/bucket nuevos vacíos. Si ya hiciste pruebas de restauración en la tabla nueva, no vuelvas a ejecutar el restore encima sin vaciarla antes (el script hace `Put` de los ítems del export, pero no borra ítems que existan en la tabla y no estén en el export nuevo).

### 0.6 Fuera de alcance

- No se migran logs de CloudWatch, usuarios/roles IAM, distribution IDs, state de Terraform ni buckets de backups históricos de la cuenta anterior (se conservan allí hasta el retiro).
- `ops_profile="basic"` (SNS/alarmas/AWS Budget) sigue pendiente por decisión del dueño; para esta migración usar `ops_profile = "free"` salvo indicación contraria.
- WAF y dominio personalizado/ACM no forman parte de la infraestructura actual.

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
# Manifiestos de referencia (si están en local)
Get-Content "backups\evidence\dynamodb-$BACKUP_TS.json"
Get-Content "backups\evidence\uploads-$BACKUP_TS.json"
```

3. Confirmar que tienes disponibles localmente (o recuperables del backup cifrado `config/$BACKUP_TS/`):
   - `backups/keys/ota-private.pem`
   - `android/keystore/tienda-release.p12` y `android/keystore.properties`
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

3. Compilar el bundle Lambda antes del apply (Terraform lo empaqueta desde `backend/dist/index.js`):

```powershell
npm --prefix backend ci
npm --prefix backend run build:lambda
```

4. Inicializar el state nuevo (vacío, no migrar el state viejo):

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

- Restaurar `backend/src/config/fcm-credentials.json` desde el backup cifrado `config/<TS>/backend/src/config/fcm-credentials.json` (o crearlo en Firebase Console si no está). Debe existir antes de un futuro `terraform apply` para que Lambda conserve `FCM_CREDENTIALS_JSON`.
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
6. Opcional: actualizar URLs de ejemplo en README/docs; los clientes/scripts leen `terraform output` para buckets/distribución.
7. **Google Cloud / Firebase:** agregar `https://<NEW_DOMAIN>` como Authorized JavaScript origin del cliente OAuth web (`1021600656444-...apps.googleusercontent.com`); si Firebase Auth lo requiere, agregar también el dominio en Authorized domains. El proyecto Firebase, `GOOGLE_CLIENT_ID/SECRET` y `fcm-credentials.json` no cambian. La app Android conserva `applicationId` y keystore, por lo que no requiere cliente Android nuevo.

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
2. **Autenticación y operación**
   - Login de empleado/cliente contra la tabla restaurada (probar credenciales válidas e inválidas; no crear ventas reales si no se van a limpiar).
   - Si hay entorno de prueba, validar Google login con el origen nuevo y una compra de prueba; si se prueba en producción, limpiar los datos de prueba o documentar su existencia.
3. **Seguridad e infraestructura**
   - `curl -I` a `/` y `/index.html`: CSP, HSTS, X-Frame-Options, etc. con el dominio nuevo.
   - CORS de API Gateway/S3: `OPTIONS` desde `https://<NEW_DOMAIN>` y `https://app.donapaty.local`; orígenes ajenos rechazados.
   - DynamoDB: PITR `ENABLED`, deletion protection activa, tabla con ítems esperados.
   - Lambda: runtime `nodejs24.x`, variables con buckets/dominio nuevos, logs JSON sin secretos.
   - Backups: ejecutar un respaldo manual en la cuenta nueva y verificar manifiestos:
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts/backup-all.ps1 `
       -Profile $NEW_PROFILE -Region $REGION `
       -BackupBucket $NEW_BACKUP_BUCKET `
       -TableName tienda-donapaty-table-production `
       -SourceBucket $NEW_UPLOADS_BUCKET
     ```
4. **Dispositivo/APK**
   - Instalar el APK `1.1.4` build `6` en emulador/teléfono de prueba (sobre v1.1.3 o limpio), iniciar sesión, abrir catálogo, scroll infinito, búsqueda, filtro y agregar al carrito.
   - Confirmar que el WebView usa `https://app.donapaty.local`, las API/imágenes van al dominio nuevo y no hay errores de CORS/certificado.
   - Confirmar que el APK nuevo acepta el OTA firmado de la cuenta nueva.

---

## 7. Fase 5 — Corte a producción

> Punto de no retorno: una vez que la primera venta/pedido se registra en la cuenta nueva, revertir a la cuenta vieja sin perder datos requiere un reverse-migration completo (no automatizado). Por eso el corte se hace en ventana congelada y con validación previa.

1. **Congelar la tienda anterior:** cerrar cajas/evitar nuevas ventas/pedidos, sincronizar colas offline (`0 pendientes`) y avisar al personal.
2. **Backup final:** ejecutar `scripts/backup-all.ps1` en la cuenta anterior y confirmar manifiestos (`dynamodb-<TS_FINAL>.json`, `uploads-<TS_FINAL>.json`, `config-<TS_FINAL>.json`).
3. **Restaurar el backup final en la cuenta nueva** (tabla y bucket nuevos vacíos; si ya estaban cargados con una prueba anterior, vaciarlos/recrearlos antes):
   - Copiar prefijo `dynamodb-exports/<TS_FINAL>/` al bucket de backups nuevo.
   - Ejecutar `restore-dynamodb-export.js` con `--allow-existing --allow-production --verify-samples 20`.
   - Sincronizar `uploads/<TS_FINAL>/` al bucket uploads nuevo.
4. **Smoke final:** productos/cantidad, logo e imágenes, login inválido/válido, health, manifest OTA/APK; si algo falla, **no abrir la tienda nueva** y volver a la vieja.
5. **Distribuir el APK nuevo y la URL nueva:**
   - Instalar el APK `1.1.4` build `6` en todos los dispositivos del personal (sobre build 5 o limpio).
   - Compartir la nueva URL web y el APK release (`https://<NEW_DOMAIN>/downloads/tienda-donapaty.apk`).
   - Confirmar en cada dispositivo login, catálogo y una operación de prueba controlada.
6. **Abrir la tienda nueva** y monitorear logs/errores de CloudWatch y API Gateway.

---

## 8. Fase 6 — Post-migración, rollback y retiro de la cuenta anterior

### 8.1 Inmediato

- Monitorear los primeros días: Lambda errors, 5xx de API Gateway, throttles, errores de CORS, imágenes 404, quejas de login/OTA.
- Actualizar en el repositorio la configuración de la cuenta nueva (backend de Terraform, `terraform.tfvars` local, dominios en environments, versión de APK) y los secretos de GitHub Actions (`AWS_ACCESS_KEY_ID/SECRET`, `TF_VAR_*`) si se van a usar; en CI el job Terraform usa el backend/state nuevo.
- Actualizar la documentación operativa con nueva cuenta, dominios, buckets, versión de OTA/APK y fecha del corte.
- Programar los respaldos periódicos con el perfil/bucket/tabla nuevos (Task Scheduler/cron) y validar un ciclo completo.

### 8.2 Retención de la cuenta anterior

- Mantener la cuenta anterior con sus backups y el estado actual sin modificaciones durante al menos **30 días** (o el plazo legal interno), como respaldo de rollback forense.
- No borrar ni vaciar el bucket de backups viejo ni el state remoto viejo al inicio.
- **Mantener viva la cuenta anterior mientras queden dispositivos con el APK viejo**, porque ese APK sigue apuntando al CloudFront/API viejos. Una vez que todos los dispositivos tengan el APK nuevo y la web nueva esté estable:
  1. Desactivar access keys/usuarios IAM de despliegue viejos.
  2. Hacer snapshot final / export de datos de la cuenta vieja si se requiere archivo.
  3. Recién entonces apagar/destruir recursos de la cuenta anterior (o cerrarla) según política de retención.
- Si se reutilizó la misma `jwt_secret`/`hashids_salt` o credenciales de Google, evaluar rotarlas después del corte y coordinar el re-login.

### 8.3 Plan de rollback

| Momento | Acción de rollback |
|---|---|
| Antes de congelar / validación falla | No tocar la cuenta anterior; descartar recursos nuevos o corregir Terraform y reintentar. |
| Corte en ventana congelada, antes de abrir la tienda nueva | Mantener la tienda vieja congelada; corregir/restaurar de nuevo; no se perdió ninguna escritura porque no se abrió la nueva. |
| Después de abrir la tienda nueva y recibir escrituras | **No** volver a la cuenta vieja sin migración inversa: exportar DynamoDB/S3 de la cuenta nueva, restaurar en la vieja y volver a cambiar APKs. Lo recomendable es no abrir hasta completar el smoke final. |
| Rollback de APK en dispositivos | El APK nuevo (mismo `applicationId` y firma) se puede reemplazar instalando el APK release v1.1.3 build 5 de la cuenta anterior; si no está disponible en el dispositivo, reinstalar desde la URL vieja o copia local en `backups/releases/`. |

---

## 9. Checklist resumida de ejecución

- [ ] Confirmar cuenta nueva, perfil IAM y `aws sts get-caller-identity`.
- [ ] Verificar backup DynamoDB/S3/config y disponibilidad de llaves OTA/Android/FCM.
- [ ] Definir nombres nuevos de buckets y dominio nuevo provisional.
- [ ] Crear state bucket/lock nuevos y actualizar `terraform/main.tf` en rama de migración.
- [ ] Crear `terraform.tfvars` nuevo y compilar `backend/dist/index.js`.
- [ ] Primer `terraform apply`; obtener `cloudfront_domain_name`.
- [ ] Actualizar `frontend_domain_name` y segundo `terraform apply` sin destroys.
- [ ] Restaurar DynamoDB en tabla vacía y verificar conteos/muestras.
- [ ] Copiar uploads S3 y verificar conteos/bytes/content-type.
- [ ] Restaurar `fcm-credentials.json`; mantener keystore y llave OTA.
- [ ] Actualizar environments/fallbacks/version APK y Google OAuth origin.
- [ ] Desplegar frontend/OTA y APK en cuenta nueva; validar manifest, CSP/CORS, API, imágenes y dispositivo.
- [ ] Congelar tienda vieja, backup final, restore final en tablas/buckets vacíos y smoke final.
- [ ] Distribuir nuevo APK/URL, abrir tienda nueva y monitorear.
- [ ] Actualizar CI/secretos/docs/respaldos; retener cuenta vieja y luego retirarla.
