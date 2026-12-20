# Runbook — Verificación Fase 7 (E2E, contratos, logs limpios, limpieza y auditoría)

## 1. Prerrequisitos

- Node.js 24+ (CI usa Node 24).
- Google Chrome instalado (Karma y Playwright usan Chrome headless; no se descargan navegadores).
- Docker opcional para DynamoDB Local (`compose.yaml`, puerto 8000).

## 2. Verificación local

```powershell
npm ci
npm --prefix backend ci
npm run verify                      # lint + Prettier + typecheck + Jest + build Angular
npm run test:frontend:ci            # Karma: 105 tests
npm run build && npm run e2e        # Playwright: 11 tests (Chrome headless)
npm audit --omit=dev --audit-level=high
npm --prefix backend audit --audit-level=high
npm --prefix backend run build:lambda
```

Resultados esperados al cierre de la fase:

- `npm run verify`: verde; Jest **52 suites / 385 tests** (incluye `lambda.spec.ts` del hotfix Node 24), Angular AOT producción OK.
- Karma: **105/105 SUCCESS** (incluye `sync.service.spec.ts`: sincronización offline, conflicto 409 y descarte; `auth.service.spec.ts` cubre login offline con expiración).
- Playwright: **11 passed** (auth/roles/logout, catálogo/carrito/checkout/pedido, POS completo, fiados, admin CRUD + imagen, cancelación de venta).
- `npm audit --omit=dev --audit-level=high`: 0 high/critical en dependencias de producción.
- `npm --prefix backend audit --audit-level=high`: 0 high/critical (quedan moderados de dev en `glob/minimatch`).
- `build:lambda`: bundle `dist/index.js` con `version=1.0.0+<gitSha>` impreso; `/health` devuelve esa versión.

### Integración DynamoDB Local (Docker)

```powershell
docker compose up -d dynamodb-local
cd backend
$env:DYNAMODB_ENDPOINT = "http://127.0.0.1:8000"
$env:DYNAMODB_TABLE = "tienda-integration-test"
npm run test:integration
cd ..
docker compose down
```

En CI el job `backend-integration` levanta `amazon/dynamodb-local` y ejecuta esta suite.

### Alcance del E2E de navegador

Playwright sirve el build de producción (`www/`) con un servidor estático SPA y simula `/api/**` con respuestas deterministas. No requiere AWS, DynamoDB real ni credenciales. Los flujos exclusivos de SQLite nativo (login offline y cola offline→sync→conflicto) se verifican con Karma y la integración DynamoDB Local; su prueba final en dispositivo real forma parte de la checklist operativa de Fase 6 (el APK usa origen nativo `https://app.donapaty.local`, sin `CapacitorHttp`).

## 3. Contratos y logs

- Contratos Zod: `backend/tests/contracts/schemas.contract.spec.ts` valida payloads reales de frontend para login, pedido, venta (todos los métodos + nota), caja, producto y fiados.
- `/health`: `{ status: 'ok', version: '1.0.0+<sha>' }`; ya no existe `640ef88-v2`.
- Logs backend: JSON en una línea con `requestId`/`X-Request-Id`, sin claves sensibles (tokens, password, cookie, sesión, etc.) y sin stack.
- Logs frontend FCM: no se imprimen tokens, payloads de notificación ni objetos de error crudos.
- `grep` de control:
  ```powershell
  Get-ChildItem backend\src -Recurse -Filter *.ts | Select-String -Pattern "console\.(log|warn|error)"
  Select-String -Path src\app\services\push-notification.service.ts -Pattern "Token recibido|Token Web|currentToken"
  ```
  El primero solo debe encontrar `backend/src/utils/logger.ts`; el segundo no debe devolver coincidencias.

## 4. Legacy eliminado

Se eliminaron del repositorio:

- `database/tienda.sql`, `database/tienda_postgresql.sql`.
- `backend/migrations/001_crear_cliente.sql`.
- `backend/vercel.json`, `backend/api/`, `backend/public/`.
- `backend/uploads/` (imágenes locales ya movidas a S3/CloudFront OAC).
- `backend/src/db/partiql.service.ts` (sin uso desde Fase 6).
- Copias locales con PII `backups/dynamodb/` y `backups/s3-uploads/`; se conservan `backups/keys`, `tfstate`, `releases` y `evidence`.

Verificación: `git ls-files | Select-String "database/|backend/migrations|backend/vercel|backend/api|backend/public|backend/uploads|partiql"` no debe devolver archivos.

## 5. Dependencias, Dependabot y auditoría

- Actualizaciones aplicadas: Angular 20.3.36, CLI/DevKit 20.3.43, `@capacitor/core|android|cli` 8.7.1, Firebase 13.5.1, override `websocket-driver@0.8.3`.
- `.github/dependabot.yml`: npm raíz agrupado (Angular/Capacitor/Firebase), npm backend, GitHub Actions y Terraform.
- CI ejecuta auditoría de producción (frontend) y auditoría high+ (backend). El árbol completo de desarrollo Angular 20 conserva avisos high en herramientas de build (`http-proxy-middleware`, `tar`, etc.) que requieren Angular 22; quedan cubiertos por Dependabot y la modernización de Fase 8.

## 6. Estado operativo post-apply (2026-12-17)

Realizado en ventana coordinada:

- `terraform apply` con `ops_profile="free"` (4 altas, 11 cambios, 0 destroys). Backups previos en `backups/evidence/_pre_apply_backup.log`.
- Hotfix PR #43: handler Lambda async de dos argumentos compatible con Node.js 24 (`/api/health` volvió a 200), `dotenv` en modo silencioso para logs JSON y `minimum_protocol_version = "TLSv1"` en CloudFront (con certificado por defecto AWS ignora `TLSv1.2_2021`; para TLS 1.2+ se requiere dominio propio + ACM). `terraform plan` posterior: **No changes**.
- Lambda recompilada y desplegada (`version=1.0.0+82cdfd4`), frontend Angular/OTA sincronizado e invalidado, APK release **v1.1.0 (build 2)** firmado y publicado en `/downloads/tienda-donapaty.apk` (copia versionada en `downloads/releases/tienda-donapaty-1.1.0-2.apk`, respaldo local en `backups/releases/`).
- **Corrección post-prueba en teléfono (2026-12-18):** el APK v1.1.0 no funcionaba porque `server.hostname = CloudFront` hacía que Capacitor interceptara `/api` e imágenes remotas; además la migración SQLite tenía `TEXT PRIMARY KEY AUTOINCREMENT` inválido y el frontend esperaba campos de sucursal antiguos. Corregido en PR #45: origen nativo `https://app.donapaty.local` permitido en CORS/S3, migración SQLite válida + recuperación de conexión tras OTA, branding con `nombre/descripcion/logo`; APK release **v1.1.1 (build 3)** publicado. Validado en emulador: API 200, login inválido 401 en UI, SQLite sin errores y OTA recargado.
- **Corrección v1.1.2 (build 4):** tras el reporte de diálogos/logins/avisos duplicados en el teléfono del dueño, se actualizó `@capgo/capacitor-social-login` a 8.7.13 con `skipAuthOnlyAuthorizationAfterSignIn`, se añadieron single-flight en login Google/empleado/cliente, push y sincronización de token, listeners nativos únicos, permiso de notificaciones solo explícito desde Perfil, deduplicación global de toasts y bloqueo de notificaciones locales OTA si el permiso no está ya concedido (evita que `LocalNotifications.schedule()` dispare el diálogo al arrancar). `npm run verify` verde (Jest 52/386), Karma **124/124 SUCCESS**, APK v1.1.2 build 4 validado en emulador en limpio sin diálogo de permiso ni avisos `Can request only one set of permissions at a time`. Publicado en producción el 2026-12-18: OTA firmado `20261218.050028` (`apkVersionCode=4`) y APK en `/downloads/tienda-donapaty.apk` + copia `/downloads/releases/tienda-donapaty-1.1.2-4.apk`; instalación limpia del APK publicado descarga el OTA nuevo y lo aplica al segundo arranque sin pedir permisos.
- Validaciones ejecutadas: `/api/health`, 404 JSON, SPA `/cajero`, headers/CSP/HSTS, cache index Miss / bundle Hit, CORS exacto, OAC uploads 200, comprobantes y S3 directo 403, DynamoDB PITR + deletion protection, API Gateway throttling 25/50, Lambda `nodejs24.x`/logs JSON/retención 14 días, login inválido 401 contra DynamoDB real.
- **Paginación del catálogo (2026-12-18):** `GET /public/productos` admite `limit` (1–50, default 16), `cursor` opaco de DynamoDB (`LastEvaluatedKey`), `q`, `idCat` e `idMarca` y responde `{ items, nextCursor, hasMore, categorias }`; sin parámetros conserva el arreglo legacy para APK/checkout anteriores. Desplegado en Lambda `1.0.0+4f33963` (`terraform apply`: 0 added, 1 changed, 0 destroyed; sin cambios de infraestructura) y frontend/OTA `20261218.190047`, invalidación CloudFront `I4NBIWS624A5A0Z0P4O7E97WA6` completada. Validado en producción: health con versión nueva, paginación con cursor sin solapamiento, legacy 170 productos, `limit=0` y cursor inválido 400, y smoke E2E móvil 390×844 (scroll infinito por cursor, búsqueda `q` con debounce, filtro `idCat` y 11 categorías desde backend).
- **Optimización del catálogo paginado (2026-12-18):** `ProductoRepository.listProductosPage` usa siempre la tabla principal (`PK = SUC#<id> AND begins_with(SK, 'PROD#')`) con lectura consistente y filtra `idCat`/`idMarca` en DynamoDB, de modo que “Todos” y una categoría comparten el mismo orden por SK (sin depender de GSI1). El endpoint devuelve `categorias` solo en la primera página (páginas con `cursor` responden `[]` y el frontend conserva las ya cargadas), y `q` normaliza acentos/mayúsculas/espacios exigiendo todos los términos en cualquier orden (p. ej. `cafe` encuentra “Café de grano”; `grano cafe` también). Desplegado en Lambda `1.0.0+39ed3f6` (`terraform apply`: 0 added, 1 changed, 0 destroyed). Validación de producción 8/8: health, primera página con 11 categorías, página con cursor sin categorías, recorrido completo de 170 productos, filtro de categoría (24 productos) preservando el orden de “Todos”, búsqueda sin acentos/por términos, y endpoint legacy en arreglo.
- **Release APK v1.1.3 (build 5):** recompilado con Fase 8 (Angular standalone/zoneless sin Ionic) y paginación backend embebidos, firmado y verificado (v2/v3, no-debuggable, `allowBackup=false`, `usesCleartextTraffic=false`). Publicado en `/downloads/tienda-donapaty.apk` y copia `/downloads/releases/tienda-donapaty-1.1.3-5.apk` (51,673,685 bytes; respaldo local `backups/releases/tienda-donapaty-1.1.3-5.apk`; invalidación `I3MP01X0B02XVGW7DMQ4TIP3GO`). Frontend/OTA firmado `20261218.191324` (`apkVersion=1.1.3`, `apkVersionCode=5`, bundle 5,483,568 bytes sha256 `06e0cdede3bb88f0f8f4549037d2d79e7d75dfd6be059ebf7a6b28ea05064952`; invalidación `IEAHPC4E4UV7DEI5W30LJXFDOW`). Validación de producción 8/8: health, manifiesto, bundle/hash, APK público y versionado, SPA, endpoint legacy y paginado.
- **Módulo admin de Clientes (2026-12-19):** nueva vista `/clientes` y endpoints admin `GET/POST /clientes`, `GET/PUT /clientes/:id` y `PATCH /clientes/:id/estado` con creación unificada (`ClienteRepository`, `UNIQUE_EMAIL`, deuda inicial y `esClienteApp`); `FiadoRepository.crearClienteRapido` delega al repositorio unificado. Desplegado en Lambda `1.0.0+488dd67` (`terraform apply`: 0 added, 1 changed, 0 destroyed) y frontend/OTA firmado `20261220.022952` (`apkVersion=1.1.3`, `apkVersionCode=5`, bundle 5,491,843 bytes sha256 `e06800531a76ada70bc008e8d0a5e50addca5d428bcec1b928b1bf4bda63f261`, invalidación CloudFront `I9ILKO7AAC1EHLUZ4KDVP1MMZO` completada). Validado en producción: health con versión nueva, `/api/clientes` y `/api/fiados` 401 sin sesión, `/api/public/tienda` y `/api/public/productos?limit=1` 200, SPA `/clientes` 200, `main` y manifiesto/bundle OTA 200; `terraform plan` posterior sin cambios.

Pendientes:

- Validar en dispositivo real el origen nativo `https://app.donapaty.local`, login con Google real, login/venta/offline/sync y corte debug→release (en emulador Android ya se validaron API, login inválido, branding, SQLite, OTA y ausencia de diálogo de permiso al arranque; falta teléfono físico). Si el dueño sigue viendo duplicados, pedir modelo/versión Android, confirmar desinstalación previa de versiones antiguas, logcat o grabación de pantalla.
- Avisar re-login general por la rotación de `JWT_SECRET`/`HASHIDS_SALT`.
- SNS/alarmas/AWS Budget siguen sin crearse (`ops_profile="free"`); activar `basic` solo si el dueño lo decide, con permisos/credenciales adecuados y confirmación del correo.
- Configurar secretos de GitHub Actions (`AWS_ACCESS_KEY_ID/SECRET`, `TF_VAR_*`) para que el job Terraform ejecute `plan` (hoy no hay secretos configurados) y aplicar branch protection con token admin.
- Confirmar checklist funcional post-apply de `docs/runbook-verificacion-fase6.md`.
