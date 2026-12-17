# Runbook — Verificación Fase 6 (Terraform remoto, `/api` same-origin y ops $0)

> Estado de implementación: rama `feat/fase6-terraform-cloudfront-api-ops`. **No se ha ejecutado `terraform apply` ni deploy.** El state migró al backend remoto.

## 1. Verificación local (sin AWS)

```powershell
npm run verify
```

Debe quedar verde: lint/Prettier, typecheck backend, Jest unitarias (49 suites / 376 tests) y build Angular producción. Ejecutar también los tests de frontend (Karma headless):

```powershell
npm run test:frontend:ci
```

Debe quedar 102/102 SUCCESS (incluye el nuevo caso de base relativa `/api` en `api-audience.spec.ts`).

Verificaciones específicas de Fase 6:

```powershell
# Normalización /api, CORS exacto y logger estructurado
npm --prefix backend run test -- --runInBand

# Build del bundle Lambda con target Node 24
npm --prefix backend run build:lambda

# Terraform sin backend/credenciales para fmt + validate
cd terraform
terraform fmt -check -recursive
terraform validate
```

Chequeos rápidos de configuración:

```powershell
# IAM Lambda sin Scan/PartiQL ni logs/S3 abiertos
Select-String -Path terraform\lambda.tf -Pattern "dynamodb:Scan|dynamodb:PartiQL|logs:CreateLogGroup|uploads\.arn\}/\*"

# Sin perfil hardcodeado en Terraform
Select-String -Path terraform\*.tf -Pattern "aws_profile|--profile"

# Backend sin restos de PartiQL
Get-ChildItem backend\src -Recurse -Filter *.ts | Select-String -Pattern "ExecuteStatementCommand|PartiQLService"
```

Ninguno debe devolver coincidencias.

## 2. Backend remoto de Terraform (ya ejecutado)

Bootstrap idempotente del bucket de state y tabla de locks (SSE-S3, BPA total, versionado, TLS obligatorio; DynamoDB `PAY_PER_REQUEST`):

```powershell
node backend/scripts/bootstrap-terraform-state.js `
  --profile terra-profile --region us-east-1 `
  --bucket tienda-donapaty-tfstate-293626296338 `
  --table tienda-donapaty-tfstate-lock
```

Migración del state local (ya realizada):

```powershell
$env:AWS_PROFILE = "terra-profile"
cd terraform
terraform init -migrate-state -force-copy -input=false
terraform state list
```

Recursos existentes importados durante Fase 6 (sin cambios de infraestructura):

```powershell
terraform import aws_cloudwatch_log_group.lambda_api /aws/lambda/tienda-donapaty-api-production
terraform import aws_s3_bucket_versioning.uploads tienda-donapaty-uploads
terraform import aws_s3_bucket_server_side_encryption_configuration.frontend tienda-donapaty-frontend
```

El state local `terraform/terraform.tfstate` quedó vacío/obsoleto; no usarlo. El state remoto está versionado en S3.

## 3. Plan de solo lectura

```powershell
$env:AWS_PROFILE = "terra-profile"
cd terraform
terraform init -input=false
terraform plan -input=false -no-color
```

Al cierre de la implementación el plan es **11 altas, 12 cambios in-place, 0 destroys** (además de `removed` sin destroy del versioning del frontend). Revisar siempre que no haya `must be replaced`, `forces replacement` ni destroys antes de aplicar.

Altas esperadas: `aws_budgets_budget.monthly`, `aws_cloudfront_function.spa_rewrite`, `aws_cloudfront_origin_access_control.uploads_oac`, `aws_cloudfront_response_headers_policy.security_headers`, 3 alarmas, `aws_s3_bucket_lifecycle_configuration.uploads`, `aws_sns_topic.alerts`, `aws_sns_topic_policy.alerts` (permite publicar a CloudWatch) y `aws_sns_topic_subscription.alerts_email`. El log group existente se importó (se actualiza retención).

Cambios esperados: API Gateway/stage (CORS prod + throttling 25/50), CloudFront (origen/behavior `/api`, behaviors uploads/frontend, función SPA, TLS 1.2, headers policy), DynamoDB (deletion protection), rol IAM (política mínima), Lambda (Node 24, bundle, env), bucket/CORS/policy/BPA de uploads, policy del frontend y log group (retención 14 días). `uploads` versioning y SSE frontend quedan sin drift tras el import.

### Prerrequisitos operativos para aplicar

- `terra-iam` no puede crear el topic SNS `tienda-donapaty-alerts-production` ni modificar AWS Budgets (solo tiene SNS para `turnos-*` y no permisos de budgets). Aplicar con credenciales de administrador/dueño o ampliar permisos de forma explícita y revisada.
- Configurar `alert_email` real en `terraform.tfvars` y confirmar el correo de suscripción SNS que llegará tras el apply (las alarmas no notifican hasta confirmar).
- Respaldos Fase 0 verificados; `terraform.tfvars` con secretos rotados; `npm --prefix backend run build:lambda` actualizado.
- Aplicar en ventana coordinada con deploy de backend/frontend/APK: la rotación de `JWT_SECRET`/`HASHIDS_SALT` invalida sesiones y el frontend nuevo usa `/api` vía CloudFront.

## 4. Validaciones funcionales post-apply (pendientes)

```powershell
$CF = "https://d1a6rub2w65qdc.cloudfront.net"

# Salud vía CloudFront same-origin y request id
curl.exe -i "$CF/api/health"

# 404 de API debe seguir siendo JSON (no index.html 200)
curl.exe -i "$CF/api/ruta-inexistente"

# Ruta profunda SPA: debe devolver index.html 200 y sin caché en edge
curl.exe -i "$CF/cajero"

# Headers de seguridad
curl.exe -I "$CF/"

# Imágenes públicas vía OAC y comprobantes fuera de CloudFront
curl.exe -I "$CF/uploads/productos/<key-existente>"
curl.exe -I "$CF/comprobantes/<key-existente>"   # debe fallar (403/404)

# S3 directo debe negar acceso público
curl.exe -I "https://tienda-donapaty-uploads.s3.us-east-1.amazonaws.com/uploads/productos/<key-existente>"
```

Comprobaciones AWS:

- Distribution: `minimum_protocol_version = TLSv1.2_2021`, behavior `/api/*` → API Gateway con `Managed-AllViewerExceptHostHeader`, behaviors de uploads con OAC, response headers policy aplicada; `/api/*` no tiene función asociada.
- Repetir `curl -I` en `/index.html` y `/version.json` dos veces: `X-Cache: Miss from cloudfront` (CachingDisabled). Para `main.<hash>.js` y `*.woff2`: `X-Cache: Hit from cloudfront` tras la primera petición.
- API Gateway stage `$default`: throttling 25/50 y CORS prod sin localhost; probar preflight permitido desde el dominio CloudFront y rechazo de otro origen.
- Lambda `tienda-donapaty-api-production`: runtime `nodejs24.x`; IAM inline solo con acciones prefijadas (sin `Scan`/`PartiQL`); log group con retención 14 días y logs JSON con `request_id`.
- DynamoDB: PITR `ENABLED` y deletion protection activa; ejecutar respaldo portable (`scripts/backup-all.ps1`) tras el hardening.
- Uploads: versioning `Enabled`, lifecycle `noncurrent_version_expiration` 30 días, CORS solo origen CloudFront en prod; subir imagen desde web/APK y verificar preflight/PUT/confirmación.
- Alarmas/SNS/Budget: 3 alarmas en estado OK, suscripción email confirmada, probar publicación de prueba SNS (si el dueño lo autoriza) y revisar presupuesto en AWS Budgets.
- Frontend web: login, catálogo, carrito, pedido, POS, subida de imagen y service worker FCM bajo CSP (revisar consola sin violaciones CSP).
- **Capacitor en dispositivo real (pendiente):** instalar APK release, verificar que el origen del WebView es `https://d1a6rub2w65qdc.cloudfront.net` y que `/api/*` llega a CloudFront sin ser interceptado por el servidor local de Capacitor. Si se intercepta, compilar con `CAPACITOR_HTTP=true` para habilitar `CapacitorHttp` nativo (sin CORS, mismo destino CloudFront) y repetir login/venta/offline/sync.
- Tras el apply: avisar re-login general y verificar `npm run deploy:frontend` / `npm run deploy:apk` usando `terraform output` (state remoto; exportar `AWS_PROFILE=terra-profile` o pasar `-Profile`).

## 5. Reversión

- El plan no destruye ni reemplaza recursos productivos. Si se requiere revertir, usar el commit anterior de Terraform y aplicar en ventana; los respaldos Fase 0 (`docs/runbook-backups.md`) cubren datos/uploads/config.
- El state remoto conserva versiones históricas en S3 (versionado activo); no borrar el bucket ni la tabla de locks.
- La rotación de JWT/HASHIDS no es reversible hacia los defaults antiguos (rechazados por `cargarEnv`); si se revierte el código, mantener secretos rotados.
