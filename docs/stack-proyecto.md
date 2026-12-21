# Stack del proyecto — Tienda Doña Paty

> Documento de onboarding técnico y operativo.
> Estado de referencia: **2026-12-20**.
> Este documento **no contiene valores de secretos ni contraseñas**; solo nombres, ubicaciones y enlaces a consolas. Para la entrega de credenciales usar [`docs/plan-traspaso-proyecto.md`](plan-traspaso-proyecto.md).

## 1. Resumen ejecutivo

**Tienda Doña Paty** es una plataforma integral para una tienda de abarrotes que combina:

- **POS / Caja** para ventas en mostrador, cobro en efectivo, tarjeta, transferencia y fiado, apertura/cierre de caja y cortes.
- **Catálogo digital / pedidos en línea** con carrito, checkout, pedidos de clientes y carga de comprobantes.
- **Administración** de productos, categorías, marcas, empleados, clientes, mermas, fiados, pedidos en línea, configuración y reportes.
- **App Android** con Capacitor (WebView local), operación offline con SQLite cifrado, sincronización, escaneo de códigos de barras/QR, notificaciones push FCM, login con Google y actualizaciones OTA firmadas.
- **Backend serverless 100% AWS** (API Gateway HTTP API + Lambda Node.js 24 + DynamoDB Single-Table + S3 + CloudFront), aprovisionado con Terraform.

El repositorio es un monorepo:

- Raíz: aplicación Angular 20 + Capacitor + scripts de despliegue/OTA/backups + Terraform + Android + E2E.
- `backend/`: API Express empaquetada como Lambda, scripts operativos y pruebas Jest.

## 2. Arquitectura

```mermaid
flowchart TD
    Web["Web SPA/PWA\nAngular 20 zoneless"] --> CF
    APK["APK Android\nCapacitor 8 + SQLite offline"] --> CF
    CF["Amazon CloudFront\nE3DK9EEDC1FC49\nCSP · HSTS · OAC · SPA rewrite"] -->|"/api/*"| APIGW["API Gateway HTTP API v2\nwfmysh2uh4"]
    APIGW --> LAMBDA["AWS Lambda\nNode.js 24 · Express 5 · esbuild\n512 MB · 29 s"]
    LAMBDA --> DDB["DynamoDB Single-Table\nPITR · deletion protection"]
    LAMBDA --> UPLOADS["S3 uploads privado\nOAC + URLs prefirmadas"]
    CF -->|"/uploads/productos, /uploads/tienda"| UPLOADS
    CF -->|"default behavior"| FRONT["S3 frontend\nbuild Angular"]
    CF -->|"/updates/* y /downloads/*"| FRONT
    LAMBDA -->|"Google OAuth / FCM"| GOOGLE["Google Cloud + Firebase\ndonapaty"]
    LAMBDA -->|"Opcional"| OFF["Open Food Facts API"]
    OTA["OTA firmado RSA-PSS\nversion.json + bundle zip"] --> FRONT
```

### Flujo de una petición web

1. El navegador entra a `https://d1a6rub2w65qdc.cloudfront.net` y recibe el build Angular desde S3 (con SPA fallback para rutas como `/clientes`, `/fiados`, `/cajero`).
2. Las llamadas al backend usan `/api/*` en el mismo dominio CloudFront; CloudFront las envía sin caché a API Gateway HTTP API (`$default` route) y éste al Lambda.
3. Express normaliza el prefijo `/api` y expone los módulos de dominio (`/auth`, `/productos`, `/ventas`, `/caja`, `/fiados`, `/clientes`, `/pedidos`, `/empleados`, etc.).
4. El Lambda persiste en DynamoDB y S3; las imágenes públicas se sirven por CloudFront con OAC desde el bucket privado de uploads; los comprobantes solo mediante URL prefirmada.

### App Android

- WebView local con origen propio `https://app.donapaty.local` (no usar el dominio CloudFront: Capacitor lo interceptaría).
- El bundle web se compila dentro de `www/` y se sincroniza con Capacitor.
- Datos offline en SQLite cifrado (SQLCipher) + `jeep-sqlite`, sincronización con el backend y cola de pendientes.
- Actualizaciones OTA desde CloudFront (`/updates/version.json` + `bundle-*.zip`) firmadas con RSA-PSS-SHA256 usando la llave privada OTA.
- La distribución es por descarga directa del APK desde CloudFront (`/downloads/tienda-donapaty.apk`); **no se usa Google Play Store**.

## 3. Stack por capa

### 3.1 Frontend web y móvil

| Área            | Herramienta / Librería                                                       | Versión                       | Uso                                                    |
| --------------- | ---------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------ |
| Framework       | Angular                                                                      | `^20.3.36`                    | Standalone components, zoneless, lazy loading por ruta |
| Lenguaje        | TypeScript                                                                   | `~5.9.0`                      | Tipado estricto                                        |
| Reactividad     | RxJS                                                                         | `~7.8.0`                      | Servicios HTTP y estado                                |
| Estilos         | Tailwind CSS + SCSS                                                          | `^3.4.19`                     | Design system propio (sin Ionic)                       |
| UI              | UI kit propio + Material Symbols + fuentes locales                           | —                             | Modales, toasts, spinners, iconos                      |
| Móvil           | Capacitor Core/CLI/Android                                                   | `^8.7.1`                      | Contenedor nativo                                      |
| OTA             | `@capgo/capacitor-updater`                                                   | `^8.51.15`                    | Actualizaciones en vivo firmadas                       |
| SQLite          | `@capacitor-community/sqlite` + `jeep-sqlite`                                | `^8.1.0` / `^2.8.0`           | Base local cifrada y sincronización                    |
| Seguridad móvil | `@aparajita/capacitor-secure-storage`, `@aparajita/capacitor-biometric-auth` | `^10.0.0`                     | Sesión nativa y biometría                              |
| Escaneo         | `@capacitor-mlkit/barcode-scanning` + `@undecaf/barcode-detector-polyfill`   | `^8.0.1` / `^0.9.23`          | Códigos de barras/QR                                   |
| Notificaciones  | `@capacitor/push-notifications`, `@capacitor/local-notifications`            | `^8.1.2` / `^8.3.1`           | Push FCM y avisos locales                              |
| Social login    | `@capgo/capacitor-social-login`                                              | `8.7.13`                      | Login con Google                                       |
| Otros plugins   | camera, filesystem, share, network, haptics, keyboard, status-bar, app       | `^8.x` / `8.x`                | Capacidades nativas                                    |
| PDF / reportes  | `jspdf`, `html2canvas`, `jszip`                                              | `^4.2.1`, `^1.5.0`, `^3.10.1` | Comprobantes/reportes y empaquetado                    |
| Firebase web    | `firebase`                                                                   | `^13.5.1`                     | FCM web/service worker                                 |

Archivos clave:

- `src/app/app.routes.ts`: rutas (público, login, catálogo, carrito, checkout, perfil, admin, cajero, ventas, caja, fiados, clientes, empleados, etc.).
- `src/app/shared/admin-shell/`: layout y navegación administrativa.
- `src/environments/environment.prod.ts` y `environment.ts`: URLs de API/CloudFront/uploads y configuración pública de Firebase.
- `capacitor.config.ts`: `appId=com.donapaty.tienda`, hostname nativo `app.donapaty.local`, llave pública OTA.
- `src/firebase-messaging-sw.js`: service worker de notificaciones web.
- `src/environments/ota-public-key.ts`: clave pública OTA (versionada).

### 3.2 Backend

| Área             | Herramienta / Librería                                                           | Versión                             | Uso                                                                  |
| ---------------- | -------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| Runtime          | Node.js                                                                          | 24.x (CI/build Lambda)              | Ejecución local y en Lambda                                          |
| Lenguaje         | TypeScript                                                                       | `~5.9.3`                            | Compilación estricta                                                 |
| Framework HTTP   | Express                                                                          | `^5.2.1`                            | API REST                                                             |
| Adaptador Lambda | `@vendia/serverless-express`                                                     | `^4.12.6`                           | Empaquetado Express en Lambda                                        |
| Validación       | Zod                                                                              | `^4.6.1`                            | Schemas de body/query/params                                         |
| AWS SDK          | `@aws-sdk/client-dynamodb`, `lib-dynamodb`, `client-s3`, `s3-request-presigner`  | `^3.1129` / `^3.1121`               | DynamoDB y S3                                                        |
| Seguridad        | Helmet, express-rate-limit, bcryptjs, jsonwebtoken, google-auth-library, hashids | versiones en `backend/package.json` | Cabeceras, rate limit, contraseñas, JWT, Google OAuth, IDs ofuscados |
| Push             | firebase-admin                                                                   | `^14.4.0`                           | FCM                                                                  |
| Build            | esbuild                                                                          | `^0.28.2`                           | Bundle Lambda `dist/index.js` (`--target=node24`)                    |
| HTTP local       | dotenv, cors                                                                     | `^17.4.2`, `^2.8.6`                 | Desarrollo local                                                     |

Módulos principales en `backend/src/modules/`:

- `auth`: login empleados (correo/contraseña + JWT), login Google clientes, sesión.
- `productos`, `catalogos`, `marcas`, `categorias`, `sucursal`, `configuracion`, `empleados`, `clientes`.
- `ventas`, `caja`, `fiados`, `mermas`, `pedidos`, `notificaciones`, `uploads`, `public` (catálogo público), `admin` (pedidos online).

Infraestructura de código:

- `backend/src/app.ts`: monta routers (`/auth`, `/productos`, `/clientes`, `/fiados`, `/ventas`, `/caja`, etc.) y middlewares.
- `backend/src/container.ts`: contenedor de dependencias con interfaces (SOLID/DIP).
- `backend/src/db/repositories/`: repositorios DynamoDB por dominio sobre `BaseDynamoRepository` (Query/Get/TransactWrite, sin Scan operativo).
- `backend/src/lambda.ts`: handler Lambda; versión de build inyectada en `/health`.
- `backend/scripts/`: build Lambda, backups, restore, purge de migración, bootstrap de state Terraform, seed local, etc.

### 3.3 Persistencia

- **Producción:** Amazon DynamoDB single-table `tienda-donapaty-table-production` (`PK`/`SK` + GSI1 + GSI2; `PAY_PER_REQUEST`; PITR activo; deletion protection; `prevent_destroy` en Terraform).
- **Patrones:** Zero Scan en operaciones de negocio; lecturas consistentes en tabla principal; transacciones para ventas/stock/idempotencia/correos únicos; contadores atómicos en `PK=COUNTERS`.
- **Entidades:** sucursal, cargos, empleados, clientes (con `UNIQUE_EMAIL` para correos reales), categorías, marcas, productos, ventas, pedidos de cliente, sesiones/movimientos de caja, movimientos de cuenta de fiado, tokens FCM, idempotencia.

Esquema completo en `README.md` sección 3.

- **Desarrollo local:** DynamoDB Local en Docker (`compose.yaml`, puerto `8000`, `-sharedDb -inMemory`); `backend/.env` apunta a él con `DYNAMODB_ENDPOINT` y `DYNAMODB_TABLE`.

### 3.4 Infraestructura AWS (cuenta `293626296338`, región `us-east-1`)

| Recurso                | Nombre / ID                                                                      | Notas                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| CloudFront             | `E3DK9EEDC1FC49` · `https://d1a6rub2w65qdc.cloudfront.net`                       | Behaviors S3 frontend, `/api/*`, `/uploads/*`, `/downloads/*`, `/updates/*`; CSP/HSTS; función SPA      |
| Bucket frontend        | `tienda-donapaty-frontend`                                                       | Privado, OAC, SSE-S3, sin versionado (build reproducible)                                               |
| Bucket uploads         | `tienda-donapaty-uploads`                                                        | Privado, OAC, versionado con expiración 30 días, CORS restringido                                       |
| Bucket backups         | `tienda-donapaty-backups-293626296338`                                           | Privado, SSE-S3, lifecycle: uploads 180d, exports/config 90d, manifiestos 365d                          |
| Bucket state Terraform | `tienda-donapaty-tfstate-293626296338`                                           | Versionado, SSE-S3, BPA, TLS obligatorio                                                                |
| Tabla lock Terraform   | `tienda-donapaty-tfstate-lock`                                                   | DynamoDB `LockID` (PAY_PER_REQUEST)                                                                     |
| DynamoDB               | `tienda-donapaty-table-production`                                               | Single-table; PITR + deletion protection                                                                |
| API Gateway            | HTTP API `wfmysh2uh4` (`https://wfmysh2uh4.execute-api.us-east-1.amazonaws.com`) | Stage `$default`; throttling 25 req/s / 50 burst; CORS exacto CloudFront + `https://app.donapaty.local` |
| Lambda                 | `tienda-donapaty-api-production`                                                 | `nodejs24.x`, 512 MB, timeout 29 s, logs JSON, IAM mínimo, variables de entorno de Terraform            |
| CloudWatch Logs        | `/aws/lambda/tienda-donapaty-api-production`                                     | Retención 14 días (configurable)                                                                        |
| Operación/alertas      | `ops_profile = "free"`                                                           | SNS/alarmas/AWS Budget **no creados** (pendiente decisión `basic`)                                      |
| IAM despliegue         | Usuario/perfil `terra-iam` / `terra-profile`                                     | Durante migración se recomienda usuario nuevo en cuenta destino                                         |

### 3.5 Infraestructura como código y CI/CD

| Herramienta         | Versión / uso                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Terraform           | `1.14.8` (CI y local); provider AWS `~> 6.0`, archive `~> 2.4`                                                                                                          |
| Backend Terraform   | S3 remoto `s3://tienda-donapaty-tfstate-293626296338/tienda-donapaty/terraform.tfstate` + lock DynamoDB                                                                 |
| GitHub Actions      | `.github/workflows/ci.yml`: Backend Jest, integración DynamoDB Local en Docker, Frontend lint/format/build/Karma, E2E Playwright, Terraform fmt/validate/plan, gitleaks |
| Dependabot          | `.github/dependabot.yml`                                                                                                                                                |
| Deploy frontend/OTA | `scripts/deploy-frontend.ps1` (`npm run deploy:frontend`)                                                                                                               |
| Deploy APK          | `scripts/deploy-apk.ps1` (`npm run deploy:apk`)                                                                                                                         |
| Deploy backend      | `npm --prefix backend run build:lambda` + `terraform -chdir=terraform apply`                                                                                            |
| Backups             | `scripts/backup-all.ps1` + scripts en `backend/scripts/`                                                                                                                |
| Migración AWS       | `docs/runbook-migracion-cuenta-aws.md` (plan listo, no ejecutado)                                                                                                       |

### 3.6 Pruebas y calidad

| Herramienta                                 | Versión                            | Cobertura actual aprox.                                                                                                            |
| ------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Jest + ts-jest + Supertest                  | Jest `^30.5.0`, ts-jest `^29.4.12` | **435 tests backend** (58 suites; unitarios + contrato + integración HTTP mockeada; `tests/integration` aparte con DynamoDB Local) |
| Karma + Jasmine + ChromeHeadless            | Karma `~6.4.0`, Jasmine `~5.1.0`   | **144 tests frontend**                                                                                                             |
| Playwright                                  | `^1.66.0` (Chrome headless)        | **15 tests E2E** con build real y API mockeada                                                                                     |
| ESLint + typescript-eslint + Angular ESLint | `^9.16.0` / `^20.0.0`              | `npm run lint`                                                                                                                     |
| Prettier                                    | `^3.9.6`                           | `npm run format:check`                                                                                                             |
| gitleaks                                    | GitHub Action                      | Escaneo de secretos en CI                                                                                                          |
| npm audit                                   | —                                  | Producción frontend / high+ backend en CI                                                                                          |

### 3.7 Servicios externos

- **Google Cloud / Google Identity Services**: OAuth web y nativo con `GOOGLE_WEB_CLIENT_ID` en frontend y `GOOGLE_CLIENT_ID/SECRET` en backend; proyecto Google/Firebase `donapaty` (número `1021600656444`).
- **Firebase / FCM**: notificaciones push web y Android; `firebase-messaging-sw.js`, `android/app/google-services.json`, `backend/src/config/fcm-credentials.json` (service account).
- **Open Food Facts** (opcional): consulta/uso de imágenes de productos; `OPEN_FOOD_FACTS_USER_AGENT` configurable en backend. Sin credenciales.

## 4. Estado actual de producción (referencia 2026-12-20)

- **Último despliegue backend:** Lambda `1.0.0+488dd67` (incluye módulo admin `/clientes`), confirmado con `/api/health`.
- **Frontend/OTA desplegado:** `https://d1a6rub2w65qdc.cloudfront.net`; manifiesto `/updates/version.json` versión `20261220.022952` (APK objetivo `1.1.3`, build `5`).
- **APK release vigente:** v1.1.3 build 5; APK en `/downloads/tienda-donapaty.apk` y copia versionada `/downloads/releases/tienda-donapaty-1.1.3-5.apk`.
- **Último respaldo completo:** timestamp `20261220-032449` (DynamoDB 419 ítems; uploads 354 objetos / 646,225,548 bytes; config 10 archivos críticos). Ver `docs/runbook-backups.md`.
- **Rama `main`:** `da592c4` (sincronizada con develop tras PRs #75/#76; mismo código funcional desplegado más scripts/docs).

## 5. Estructura del repositorio

```text
/
├─ src/                         # Angular 20 + Capacitor
│  ├─ app/                      # páginas, servicios, modelos, shared UI
│  ├─ environments/             # environment.ts / environment.prod.ts / ota-public-key.ts
│  └─ firebase-messaging-sw.js
├─ backend/
│  ├─ src/                      # Express + dominios + repositorios + configuración
│  ├─ scripts/                  # build-lambda, backup/restore/purge, bootstrap state, seed
│  └─ tests/                    # Jest unit/contract/integration HTTP
├─ android/                     # Proyecto Android Capacitor (Gradle, keystore local ignorado)
├─ terraform/                   # IaC (CloudFront, S3, DynamoDB, Lambda, API GW, IAM, logs)
├─ scripts/                     # deploy-frontend.ps1, deploy-apk.ps1, backup-all.ps1, OTA
├─ e2e/                         # Playwright specs + mock API + static server
├─ docs/                        # ADRs, runbooks, plan de migración, stack y traspaso
├─ backups/                     # Local ignorado: keys, releases, evidence, tfstate backups
├─ compose.yaml                 # DynamoDB Local
└─ .github/workflows/ci.yml     # Pipeline CI
```

## 6. Configuración, variables y secretos (solo nombres)

### 6.1 Backend (`backend/.env` local; variables en Lambda vía Terraform)

- `NODE_ENV`, `PORT`, `DEFAULT_SUCURSAL_ID`, `CLIENT_URL`
- `JWT_SECRET`, `HASHIDS_SALT`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `AWS_REGION`, `AWS_BUCKET_NAME`, `UPLOADS_CDN_URL`, `DYNAMODB_TABLE`, `DYNAMODB_ENDPOINT` (solo local), `DYNAMODB_TABLE`
- `FCM_CREDENTIALS_JSON` (en Lambda) o `backend/src/config/fcm-credentials.json` (local)
- `OPEN_FOOD_FACTS_USER_AGENT` (opcional)

### 6.2 Terraform (`terraform/terraform.tfvars`, ignorado por git)

Obligatorias: `jwt_secret`, `google_client_id`, `google_client_secret`, `hashids_salt`, `bucket_name`, `uploads_bucket_name`, `frontend_domain_name`.
Opcionales/operativas: `aws_region`, `environment`, `app_name`, `default_sucursal_id`, `native_app_hostname`, `ops_profile`, `alert_email`, `monthly_budget_limit_usd`, `lambda_log_retention_days`, `api_throttling_rate_limit`, `api_throttling_burst_limit`.

Backend remoto definido en `terraform/main.tf`:
`bucket = "tienda-donapaty-tfstate-293626296338"`, `key = "tienda-donapaty/terraform.tfstate"`, `region = "us-east-1"`, `dynamodb_table = "tienda-donapaty-tfstate-lock"`.

### 6.3 GitHub Actions secrets usados

`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `TF_VAR_JWT_SECRET`, `TF_VAR_GOOGLE_CLIENT_ID`, `TF_VAR_GOOGLE_CLIENT_SECRET`, `TF_VAR_HASHIDS_SALT`, `TF_VAR_FRONTEND_DOMAIN_NAME`, `TF_VAR_BUCKET_NAME`, `TF_VAR_UPLOADS_BUCKET_NAME`, `TF_VAR_OPS_PROFILE`, `TF_VAR_ALERT_EMAIL` (los últimos cinco con fallback a valores actuales en `ci.yml`).

### 6.4 Archivos locales sensibles (ignorados por git y respaldados en `config/`)

- `backend/.env`
- `terraform/terraform.tfvars`
- `terraform/terraform.tfstate.backup`
- `backend/src/config/fcm-credentials.json`
- `backups/keys/ota-private.pem`
- `backups/keys/tienda-release.p12`
- `backups/keys/keystore-credentials.txt`
- `android/keystore/tienda-release.p12`
- `android/keystore.properties`
- `android/app/google-services.json`

## 7. Herramientas y comandos

### 7.1 Requisitos locales

| Herramienta        | Versión recomendada                                                    | Uso                                              |
| ------------------ | ---------------------------------------------------------------------- | ------------------------------------------------ |
| Node.js            | 24.x (CI/build Lambda; actualmente local v26.8.1 compatible)           | Frontend y backend                               |
| npm                | incluido con Node                                                      | Dependencias y scripts                           |
| Angular CLI        | 20.3.43 (devDependency)                                                | `ng build/test/lint`                             |
| GitHub CLI (`gh`)  | actual                                                                 | PRs, checks, merge                               |
| AWS CLI            | v2                                                                     | STS, S3, CloudFront, DynamoDB                    |
| Terraform          | 1.14.8                                                                 | IaC y outputs de deploy                          |
| Docker             | actual                                                                 | DynamoDB Local (`compose.yaml`) y CI integration |
| Java / Android SDK | JDK 21 + Android SDK (compileSdk 36, build-tools, `apksigner`, `aapt`) | Compilar APK release                             |
| Gradle             | wrapper 8.14.3 (AGP 8.13.0)                                            | Build Android                                    |
| Google Chrome      | actual                                                                 | Karma, Playwright, verificación web              |
| PowerShell         | 5+ / 7                                                                 | Scripts `scripts/*.ps1`                          |

### 7.2 Comandos frecuentes

```powershell
# Instalación
npm ci
npm --prefix backend ci

# Desarrollo local
docker compose up -d dynamodb-local
npm --prefix backend run dev
npm start                       # Angular dev en http://localhost:4200

# Verificación completa (lint, formato, typecheck, Jest, build)
npm run verify

# Pruebas
npm run test:frontend:ci        # Karma headless
npm run build; npm run e2e      # Playwright
npm --prefix backend run test:integration   # requiere DynamoDB Local

# Backend Lambda
npm --prefix backend run build:lambda
terraform -chdir=terraform plan
terraform -chdir=terraform apply

# Frontend + OTA y APK
npm run deploy:frontend         # build + OTA firmado + S3 sync + invalidación
npm run deploy:apk              # Gradle release + firma + subida APK + invalidación

# Respaldos y restauración
powershell -ExecutionPolicy Bypass -File scripts/backup-all.ps1 -Profile terra-profile -Region us-east-1
node backend/scripts/restore-dynamodb-export.js --dry-run ...
node backend/scripts/purge-migration-targets.js --dry-run ...
```

### 7.3 Build Android

- `applicationId`: `com.donapaty.tienda`
- `minSdkVersion`: 24 · `compileSdkVersion`/`targetSdkVersion`: 36
- Versión única en `android/version.properties` (`VERSION_NAME`, `VERSION_CODE`).
- Firma release: `android/keystore/tienda-release.p12` + `android/keystore.properties` (o variables `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
- Firma OTA: `backups/keys/ota-private.pem`; pública en `src/environments/ota-public-key.ts`.

## 8. Páginas web y consolas a ingresar

### 8.1 Producción pública

| Página                 | URL                                                                                  | Uso                                                     |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| Tienda web             | https://d1a6rub2w65qdc.cloudfront.net                                                | App web / login                                         |
| Login                  | https://d1a6rub2w65qdc.cloudfront.net/login                                          | Acceso empleados/clientes                               |
| Health API             | https://d1a6rub2w65qdc.cloudfront.net/api/health                                     | Verificar versión Lambda (`1.0.0+488dd67`)              |
| Manifiesto OTA         | https://d1a6rub2w65qdc.cloudfront.net/updates/version.json                           | Versión OTA vigente                                     |
| Descarga APK           | https://d1a6rub2w65qdc.cloudfront.net/downloads/tienda-donapaty.apk                  | Distribución Android                                    |
| APK versionado vigente | https://d1a6rub2w65qdc.cloudfront.net/downloads/releases/tienda-donapaty-1.1.3-5.apk | Copia inmutable                                         |
| API Gateway directo    | https://wfmysh2uh4.execute-api.us-east-1.amazonaws.com                               | Referencia técnica (web/app usan `/api` por CloudFront) |

### 8.2 GitHub

| Página                 | URL                                                               |
| ---------------------- | ----------------------------------------------------------------- |
| Repositorio            | https://github.com/SandyGanchez/Tienda                            |
| Actions / CI           | https://github.com/SandyGanchez/Tienda/actions                    |
| Secrets de Actions     | https://github.com/SandyGanchez/Tienda/settings/secrets/actions   |
| Variables de Actions   | https://github.com/SandyGanchez/Tienda/settings/variables/actions |
| Ramas y protección     | https://github.com/SandyGanchez/Tienda/settings/branches          |
| Dependabot / seguridad | https://github.com/SandyGanchez/Tienda/security                   |
| Pull requests          | https://github.com/SandyGanchez/Tienda/pulls                      |
| Releases / tags        | https://github.com/SandyGanchez/Tienda/tags                       |

### 8.3 AWS Console (cuenta `293626296338`, región `us-east-1`)

> Acceso root/SSO: https://console.aws.amazon.com/ · Si se usan usuarios IAM: https://293626296338.signin.aws.amazon.com/console

| Servicio                  | URL                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| CloudFront (distribución) | https://console.aws.amazon.com/cloudfront/v4/home?region=us-east-1#/distributions/E3DK9EEDC1FC49                                                 |
| S3 frontend               | https://s3.console.aws.amazon.com/s3/buckets/tienda-donapaty-frontend?region=us-east-1                                                           |
| S3 uploads                | https://s3.console.aws.amazon.com/s3/buckets/tienda-donapaty-uploads?region=us-east-1                                                            |
| S3 backups                | https://s3.console.aws.amazon.com/s3/buckets/tienda-donapaty-backups-293626296338?region=us-east-1                                               |
| S3 state Terraform        | https://s3.console.aws.amazon.com/s3/buckets/tienda-donapaty-tfstate-293626296338?region=us-east-1                                               |
| DynamoDB (tabla)          | https://us-east-1.console.aws.amazon.com/dynamodbv2/home?region=us-east-1#table?name=tienda-donapaty-table-production                            |
| DynamoDB (tabla lock)     | https://us-east-1.console.aws.amazon.com/dynamodbv2/home?region=us-east-1#table?name=tienda-donapaty-tfstate-lock                                |
| Lambda                    | https://us-east-1.console.aws.amazon.com/lambda/home?region=us-east-1#/functions/tienda-donapaty-api-production                                  |
| API Gateway               | https://us-east-1.console.aws.amazon.com/apigateway/home?region=us-east-1#/apis/wfmysh2uh4                                                       |
| CloudWatch Logs           | https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1#logsV2:log-groups (grupo `/aws/lambda/tienda-donapaty-api-production`) |
| IAM                       | https://us-east-1.console.aws.amazon.com/iam/home?region=us-east-1                                                                               |
| Facturación               | https://console.aws.amazon.com/billing/home?region=us-east-1                                                                                     |
| AWS Budgets               | https://console.aws.amazon.com/billing/home#/budgets                                                                                             |

### 8.4 Google Cloud y Firebase

| Página                               | URL                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| Google Cloud Console                 | https://console.cloud.google.com/                                             |
| Credenciales OAuth                   | https://console.cloud.google.com/apis/credentials                             |
| Pantalla de consentimiento OAuth     | https://console.cloud.google.com/apis/credentials/consent                     |
| IAM de Google Cloud                  | https://console.cloud.google.com/iam-admin/iam                                |
| Firebase (proyecto `donapaty`)       | https://console.firebase.google.com/project/donapaty/overview                 |
| Firebase Authentication              | https://console.firebase.google.com/project/donapaty/authentication           |
| Firebase Auth · proveedores          | https://console.firebase.google.com/project/donapaty/authentication/providers |
| Firebase Auth · dominios autorizados | https://console.firebase.google.com/project/donapaty/authentication/settings  |
| Firebase Cloud Messaging             | https://console.firebase.google.com/project/donapaty/messaging                |
| Configuración del proyecto Firebase  | https://console.firebase.google.com/project/donapaty/settings/general         |

> En Google Cloud/Firebase verificar el proyecto asociado a `GOOGLE_WEB_CLIENT_ID` (prefijo `1021600656444-...`) y `google-services.json`. Si se migra a un dominio CloudFront nuevo, agregar el dominio en Authorized JavaScript origins y en Firebase Auth Authorized domains.

### 8.5 Desarrollo, Android y servicios externos

| Página               | URL                                        | Uso                               |
| -------------------- | ------------------------------------------ | --------------------------------- |
| App local Angular    | http://localhost:4200                      | Desarrollo web                    |
| Backend local        | http://localhost:3000/health               | API local                         |
| DynamoDB Local       | http://127.0.0.1:8000                      | DynamoDB en Docker local          |
| Karma UI             | http://localhost:9876                      | Tests frontend en modo watch      |
| Android Studio       | https://developer.android.com/studio       | SDK/emulador                      |
| Gradle distributions | https://services.gradle.org/distributions/ | Wrapper Android 8.14.3            |
| Open Food Facts      | https://world.openfoodfacts.org/           | API pública opcional (sin cuenta) |

## 9. Documentación relacionada

- `README.md`: arquitectura, modelo DynamoDB, comandos y convenciones.
- `docs/plan-traspaso-proyecto.md`: plan de entrega de credenciales, secretos y operación.
- `docs/runbook-migracion-cuenta-aws.md`: migración completa a otra cuenta AWS (no ejecutada).
- `docs/runbook-backups.md`: respaldos, restauración y purga de destinos.
- `docs/runbook-apk-release.md`: APK release, keystore, OTA y distribución.
- `docs/runbook-verificacion-fase7.md`: estado operativo e historial de despliegues.
- `docs/runbook-uploads-oac.md`, `docs/runbook-verificacion-fase5.md`, `docs/runbook-verificacion-fase6.md`.
- `docs/adr/0001..0009`: decisiones de arquitectura (identidad offline, APK/OTA, uploads OAC, sucursal/dinero, Terraform remoto, E2E, Angular sin Ionic, origen nativo Android).
- `AUTH_SETUP.md`: variables de autenticación y flujo de sesión.

## 10. Pendientes y notas operativas conocidas

- `ops_profile = "free"`: SNS, alarmas CloudWatch y AWS Budget definidos en Terraform pero **no activos**; activar `basic` requiere decisión del dueño y confirmar correo.
- Sin dominio propio/ACM: se usa dominio crudo CloudFront; TLS 1.2+ y URL estable requieren dominio + certificado (útil antes de una futura migración).
- FCM usa archivo local `fcm-credentials.json` inyectado por Terraform a Lambda, no SSM.
- No hay Google Play Store; APK por descarga directa/OTA.
- Rotar `JWT_SECRET`/`HASHIDS_SALT` invalida sesiones y cambia IDs codificados; coordinar con usuarios.
- La migración a otra cuenta AWS cambiará el dominio CloudFront y exigirá APK nuevo (ver runbook de migración).
