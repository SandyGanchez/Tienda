# Runbook — Secretos, uploads S3 prefirmados y CloudFront OAC (Fase 4)

## 1. Estado actual y hallazgos

- `terraform/terraform.tfvars` local (ignorado por git) ya contiene `jwt_secret`, `hashids_salt`, `google_client_id` y `google_client_secret` con valores **no** iguales a los defaults antiguos. Desde Fase 6 el state es remoto (`s3://tienda-donapaty-tfstate-293626296338` + lock DynamoDB) y el plan de solo lectura sin aplicar (perfil default `free`) muestra **4 altas, 12 cambios in-place, 0 destroys** (instrucción del dueño: aplicar/deploy al final y SNS/Budget pendientes; `basic` activa SNS/alarmas/Budget).
- El Lambda de producción **aún usa los defaults antiguos** (`JWT_SECRET`/`HASHIDS_SALT`) y Node 20 hasta aplicar el plan y desplegar; no se ejecutó `terraform apply`.
- Se importaron a Terraform los recursos existentes de `tienda-donapaty-uploads`: bucket, ownership controls, public access block, SSE-S3, CORS, versionado, bucket policy, log group del Lambda y SSE del frontend (state remoto); el respaldo del state local previo al import está en `backups/tfstate/`.
- Se ejecutó la copia aditiva de imágenes legacy: 174/174 objetos públicos copiados de `productos/*` y `tienda/*` a `uploads/productos/*` y `uploads/tienda/*` (0 errores, 174 verificados por tamaño/ETag). Los 6 comprobantes existentes permanecen en `comprobantes/` sin tocar. La verificación DynamoDB comprobó 164/164 referencias públicas (productos/logos) resolubles en el bucket.
- **FCM sigue local por decisión del dueño:** `backend/src/config/fcm-credentials.json` o `FCM_CREDENTIALS_JSON` en Lambda; no hay SSM en esta fase.
- **Prueba real S3:** se validó un PUT prefirmado con `Content-Type`/`Content-Length` firmados (200 con la longitud correcta, 403 al alterar la longitud) y `HeadObject` leyó MIME/tamaño correctos; el objeto temporal se eliminó. No se aplicó Terraform ni se desplegó el Lambda/frontend.

## 2. Secretos obligatorios y arranque fail-fast

`backend/.env` (local, no versionado) debe definir al menos:

```dotenv
NODE_ENV=production
CLIENT_URL=https://d1a6rub2w65qdc.cloudfront.net
JWT_SECRET=<aleatorio, >=32 caracteres en producción>
HASHIDS_SALT=<aleatorio, >=16 caracteres en producción>
GOOGLE_CLIENT_ID=<google client id>
GOOGLE_CLIENT_SECRET=<google client secret>
AWS_REGION=us-east-1
AWS_BUCKET_NAME=tienda-donapaty-uploads
DYNAMODB_TABLE=tienda-donapaty-table-production
UPLOADS_CDN_URL=https://d1a6rub2w65qdc.cloudfront.net
```

- `cargarEnv` falla al arrancar si falta cualquiera de las variables requeridas, si se usan los secretos por defecto antiguos o si `UPLOADS_CDN_URL`/`CLIENT_URL` no son URLs válidas.
- `terraform/variables.tf` exige los secretos en `terraform.tfvars` y rechaza los defaults antiguos/placeholders.
- Para desarrollo local, copia `backend/.env.example` y reemplaza secretos; no uses los valores antiguos.
- **Rotación de JWT/HASHIDS (responsable: dueño):** los valores nuevos ya están en `terraform.tfvars`; al aplicar Terraform se actualiza el Lambda. Avisar al personal que deberán iniciar sesión de nuevo (los JWT previos quedan inválidos). Verificar login online y que los IDs ofuscados de respuestas nuevas se generan correctamente (DynamoDB usa IDs numéricos internos).

## 3. Despliegue coordinado (pendiente de ejecución)

> **Ventana:** aplicar Terraform privatea el bucket y cambia CORS/policy; el frontend/APK anteriores dejarán de ver imágenes/subir archivos. Desplegar backend + frontend + APK release en la misma ventana y avisar re-login.

Orden recomendado:

1. **Respaldos ya verificados** (Fase 0) y copias de imágenes ya creadas (sección 1). Se pueden repetir de forma idempotente:
   ```powershell
   node backend/scripts/migrate-uploads-cdn.js --check-db
   ```
2. **Compilar Lambda** con el código nuevo:
   ```powershell
   npm --prefix backend run build:lambda
   ```
3. **Revisar y aplicar Terraform** (state remoto S3 + lock DynamoDB; perfil default `ops_profile="free"` no requiere permisos SNS/Budgets; `terraform.tfvars` con secretos rotados):
   ```powershell
   $env:AWS_PROFILE = "terra-profile"
   cd terraform
   terraform init -input=false
   terraform plan
   terraform apply
   cd ..
   ```
   El apply crea el OAC/lifecycle de uploads y behaviors `/uploads/*` + `/api/*` same-origin, headers de seguridad, SPA fallback, Node 24, IAM mínimo, log group con retención, protección de borrado DynamoDB y rota `JWT_SECRET`/`HASHIDS_SALT` en el Lambda. **SNS/Budget/alarmas quedan pendientes** con `ops_profile="free"` (no se crean; para activarlos usar `ops_profile="basic"` con permisos y correo real). Esperar a que CloudFront termine el despliegue (`Status: Deployed`). Ver `docs/runbook-verificacion-fase6.md` para validaciones.
4. **Desplegar frontend web y APK release** con el código nuevo (`npm run deploy:frontend`, `npm run deploy:apk` según runbook de Fase 3). El APK debug antiguo no tiene el nuevo flujo de uploads ni `UPLOADS_CDN_URL`; coordinar corte debug→release.
5. **Verificaciones funcionales:**
   - `https://d1a6rub2w65qdc.cloudfront.net/uploads/productos/<key>` y `/uploads/tienda/<key>` responden 200 desde CloudFront (bucket privado, sin acceso público directo).
   - Acceso directo anónimo a `https://tienda-donapaty-uploads.s3.us-east-1.amazonaws.com/uploads/productos/<key>` falla (403/403 por BPA) y `comprobantes/*` no responde por CloudFront.
   - Login en web y APK release; subir imagen de producto y logo (verificar preflight CORS, `PUT` con `Content-Length`/`Content-Type` y confirmación `HeadObject`).
   - Subir comprobante como cliente y visualizarlo como cliente/admin (URL prefirmada); confirmar que no aparece URL pública de CloudFront.
   - Intentar confirmar una key de otro producto/pedido/sucursal → 400.
   - Confirmar re-login general tras la rotación de secretos.

## 4. Script de migración/verificación de imágenes

`backend/scripts/migrate-uploads-cdn.js`:

- `--dry-run`: muestra cuántos objetos legacy se copiarían sin escribir.
- Sin `--dry-run`: copia server-side `productos/*` → `uploads/productos/*` y `tienda/*` → `uploads/tienda/*` preservando metadata (no borra originales, nunca toca `comprobantes/*`), y falla si falta alguna copia.
- `--check-db`: escanea DynamoDB (`imagenPro`, `logoSuc`) y verifica que cada URL pública legacy/actual resuelva a un objeto existente en el bucket.

## 5. Reversión

- Las copias `uploads/...` son aditivas; los objetos legacy `productos/*`/`tienda/*` se conservan. Si se revierte el `terraform apply`, volver a la policy/CORS anteriores y desplegar el frontend/backend previos; los respaldos de Fase 0 cubren DynamoDB/uploads/config.
- El state remoto está versionado en S3 (`tienda-donapaty-tfstate-293626296338`); el state local previo al import/migración está en `backups/tfstate/terraform.tfstate.pre-fase4-*` y `backups/tfstate/terraform.tfstate.pre-fase6`, y el respaldo de configuración de Fase 0 en el bucket de backups.
