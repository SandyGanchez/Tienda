# ADR 0006 — Terraform remoto, CloudFront `/api` same-origin y operación $0 (Fase 6)

- **Fecha:** 2026-12-16
- **Estado:** Implementado en rama `feat/fase6-terraform-cloudfront-api-ops`; **sin `terraform apply` ni deploy** (ventana operativa pendiente al final).
- **Contexto:** Fases 0–5 completadas. La infraestructura de producción seguía con state local, perfil AWS hardcodeado, CORS permisivo, sin headers de seguridad, Lambda Node 20 con IAM amplio y frontend/API en orígenes distintos.

## Decisiones

### 1. Estado remoto y proceso Terraform
- Backend remoto S3 `tienda-donapaty-tfstate-293626296338` (BPA total, SSE-S3 AES256, versionado, TLS obligatorio) y lock DynamoDB `tienda-donapaty-tfstate-lock` (`PAY_PER_REQUEST`). Creado con `backend/scripts/bootstrap-terraform-state.js` (idempotente).
- Migración ejecutada con `terraform init -migrate-state -force-copy`; el state remoto es la fuente de verdad. `terraform/terraform.tfstate` local queda obsoleto/vacío.
- Proveedor AWS actualizado a `~> 6.0` (6.75.0) para soportar `nodejs24.x`; `terraform/.terraform.lock.hcl` deja de ignorarse y se versiona.
- Se eliminó `var.aws_profile` y `profile` del provider: las credenciales se resuelven por entorno (`AWS_PROFILE`, `AWS_ACCESS_KEY_ID/SECRET` o rol), sin perfil hardcodeado.
- `prevent_destroy` en recursos productivos clave: buckets, tabla DynamoDB, Lambda, rol Lambda, API Gateway, distribución CloudFront, OACs y log group. Los scripts de deploy resolven outputs con `terraform output` (state remoto), no leyendo `terraform.tfstate`.
- CI añade job `terraform` con `fmt -check -recursive`, `validate` y `plan` de solo lectura cuando están configurados los secretos (AWS + `TF_VAR_*`). Sin secretos, el job valida formato/configuración y omite el plan.

### 2. Var `frontend_domain_name` para romper el ciclo de dependencias
CloudFront depende de API Gateway (origen `/api`), API Gateway/Lambda/CSP dependen del dominio CloudFront. Terraform no puede resolver ese ciclo. Se usa `var.frontend_domain_name` (default estable `d1a6rub2w65qdc.cloudfront.net`, validado sin esquema) en CORS de API Gateway, variables de entorno de Lambda, CORS de S3 y CSP. La distribución no se recrea (`prevent_destroy`); si algún día se reemplazara, actualizar la variable.

### 3. CloudFront y buckets $0
- Distribución existente (sin dominio propio, ACM/Route53 ni WAF): certificado por defecto de CloudFront (AWS fuerza TLSv1; TLSv1.2+ requiere dominio propio + ACM), origen API Gateway con TLS 1.2 y `Managed-AllViewerExceptHostHeader`; behavior `/api/*` con `CachingDisabled`; behaviors `/uploads/productos/*` y `/uploads/tienda/*` con OAC y `CachingOptimized`.

> **Nota post-apply Fase 7 (2026-12-17):** con `cloudfront_default_certificate = true` CloudFront ignora `TLSv1.2_2021` y mantiene `TLSv1`; el Terraform se alineó a `TLSv1` para evitar drift. Endurecer a TLSv1.2+ queda condicionado a configurar dominio propio + certificado ACM.
- Se eliminó `custom_error_response` global (convertía 403/404 de API en `index.html` 200). El fallback SPA se hace con una CloudFront Function `viewer-request` asociada **solo** al behavior default S3 (rutas sin extensión → `/index.html`); `/api/*` no usa función.
- Caché: `/index.html`, `/version.json`, `/updates/version.json` y `/firebase-messaging-sw.js` con `CachingDisabled`; `/*.js`, `/*.css`, `/*.woff2` y `/downloads/*` con `CachingOptimized`; default del frontend sin caché.
- Response Headers Policy con CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `X-XSS-Protection` y `Permissions-Policy`.
- CSP sin `unsafe-inline` en scripts. Para que Angular no genere el handler inline `onload="this.media='all'"` de critical CSS, la configuración de producción de Angular fija `optimization.styles.inlineCritical = false`. Se permite `https://www.gstatic.com` para el service worker de Firebase, `style-src 'unsafe-inline'` (estilos de componentes Angular/Ionic) y las fuentes de mapas/avatares/Google usadas por la app.
- Bucket frontend: se deja de gestionar `aws_s3_bucket_versioning.frontend` con bloque `removed { destroy = false }` (no se destruye nada en AWS; el bucket queda sin versionado activo). SSE-S3 explícito.
- Bucket uploads: importado su versionado existente (`Enabled`), lifecycle `noncurrent_version_expiration` 30 días + abort de multipart a 7 días, SSE-S3, CORS exacto (prod solo origen CloudFront; dev agrega localhost/capacitor), BPA total, policy OAC (nuevo `uploads_oac`).

### 4. Express y API Gateway
- Express normaliza `/api` al inicio (`quitarPrefijoApi`) manteniendo compatibilidad dual con rutas directas sin prefijo; `/api/health` y `/health` funcionan igual.
- CORS Express: en producción solo orígenes HTTPS exactos de `CLIENT_URL`, sin wildcard `*.cloudfront.net`, localhost, `192.168.*`, HTTP ni credenciales/rutas; `cargarEnv` falla al arrancar si `CLIENT_URL` de producción incumple. En dev/test se mantienen localhost/LAN/capacitor y se rechaza cualquier `*.cloudfront.net` no listado.
- API Gateway HTTP API: CORS de producción exacto solo con `https://${frontend_domain_name}` (dev conserva localhost); headers `Authorization`, `Content-Type`, `Accept`; exponer `X-Request-Id`. Throttling nativo de stage `25 req/s` sostenido y `50` ráfaga (variables configurables); sin WAF.
- Límite de `express.json`/`urlencoded` reducido de 10 MB a 256 KB.
- Request ID (`X-Request-Id` validado o UUID), logs JSON estructurados con redacción de claves sensibles, y `console.*` residual centralizado en el logger.

### 5. Lambda, IAM y operación $0
- Runtime `nodejs24.x`; bundle esbuild `--target=node24`; dependencias backend ya actualizadas. Sin X-Ray.
- IAM inline mínimo: DynamoDB solo `BatchGetItem`, `ConditionCheckItem`, `DeleteItem`, `GetItem`, `PutItem`, `Query`, `TransactWriteItems`, `UpdateItem` sobre tabla/índices (sin `Scan` ni `PartiQL*`); S3 solo `GetObject/PutObject/DeleteObject` en `uploads/productos/*`, `uploads/tienda/*`, `comprobantes/*`; logs solo `CreateLogStream/PutLogEvents` en el log group propio. Se eliminó el servicio PartiQL sin uso.
- Log group existente importado a Terraform, con retención configurable (14 días por defecto) y `prevent_destroy`.
- **Perfiles Terraform y SNS/alarmas/Budget pendientes por decisión del dueño:** `ops_profile` admite `free` (default) y `basic`. En `free` no se crean SNS, alarmas ni Budget (`count=0`) y el plan queda en 4 altas; en `basic` se habilita el stack de operaciones (3 alarmas CloudWatch ≤10: errores Lambda, throttles Lambda y 5xx del HTTP API; topic SNS con política para CloudWatch/owner y suscripción email al dueño `alert_email`; AWS Budget mensual `monthly_budget_limit_usd`, default 5 USD, alertas 80% real y 100% pronosticado) y el plan pasa a 11 altas totales, requiriendo permisos SNS/Budgets y confirmar el correo de suscripción.
- DynamoDB mantiene PITR y activa `deletion_protection_enabled = true`; el respaldo portable se cubre con `scripts/backup-all.ps1` / `backend/scripts/backup-dynamodb.js` (export `DYNAMODB_JSON` a S3) y se documenta su programación por Task Scheduler/cron sin AWS Backup de pago.

### 6. Frontend web y Capacitor
- Web de producción usa base relativa `/api` (mismo origen CloudFront, sin CORS). Dev sigue con `http://192.168.1.4:3000`.
- Capacitor usa `https://d1a6rub2w65qdc.cloudfront.net/api` como `API_BASE_URL`; `capacitor.config.ts` fija en release `server.hostname = d1a6rub2w65qdc.cloudfront.net` + `androidScheme: https` (origen WebView = CloudFront) para que `/api` sea same-origin. Queda pendiente la validación real en dispositivo; si el WebView intercepta `/api/*`, el fallback listo es `CAPACITOR_HTTP=true` (activa el plugin nativo `CapacitorHttp`, sin CORS, manteniendo destino CloudFront) y recompilar el APK.

## Consecuencias y pendientes operativos

- **No se ejecutó apply ni deploy.** Con `ops_profile="free"` (default) el apply no crea SNS/Budget/alarmas, por lo que no necesita sus permisos. Para activarlos en el futuro con `ops_profile="basic"`: `terra-iam` no tiene permisos para el topic SNS de tienda ni AWS Budgets (solo SNS `turnos-*`/lectura limitada), por lo que requiere credenciales de administrador/dueño o ampliar permisos; configurar `alert_email` real y confirmar la suscripción.
- Al aplicar el plan se actualizan `JWT_SECRET`/`HASHIDS_SALT` del Lambda (valores rotados ya en `terraform.tfvars`): avisar re-login general. También se publica el frontend con login/API vía `/api` y se debe desplegar en ventana coordinada.
- El plan revisado por defecto (`ops_profile="free"`) es **4 altas, 12 cambios in-place, 0 destroys** (incluye import previo de log group, versioning y SSE de uploads/frontend; sin recrear recursos productivos); con `ops_profile="basic"` suma las 7 altas de SNS/alarmas/Budget (11 altas totales).
- Pendiente validación en dispositivo real del spike `server.hostname` (y decisión de activar `CAPACITOR_HTTP` si aplica), pruebas funcionales post-apply y activación/confirmación de alarmas/SNS/Budget cuando el dueño lo decida.
