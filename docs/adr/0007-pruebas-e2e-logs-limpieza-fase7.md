# ADR 0007 — Fase 7: E2E, contratos, logs sin secretos, limpieza y auditoría

- **Fecha:** 2026-12-17
- **Estado:** Mergeado en PR #42 y desplegado el 2026-12-17 junto con el hotfix PR #43 (Lambda async Node 24 + TLS CloudFront); pendiente validación en dispositivo real y activación opcional de `ops_profile="basic"`.

## Contexto

Las fases 0–6 dejaron CI unitario/integración y build, pero faltaba una red E2E de navegador reproducible, versión real en `/health`, contrato explícito frontend/backend, limpieza de legacy y política de dependencias/auditoría.

## Decisiones

### 1. Playwright E2E de navegador con API `/api` simulada
- `@playwright/test` ejecuta Chromium usando Google Chrome instalado (`channel: chrome`, sin descarga de navegador en CI) contra el **build de producción** servido por un servidor estático con fallback SPA (`e2e/support/static-server.js`).
- La API se simula con `page.route('**/api/**')` mediante un mock determinista (`e2e/support/mock-api.ts`), de modo que el frontend usa la misma base relativa `/api` que en CloudFront, sin credenciales AWS ni DynamoDB real.
- Cobertura E2E (11 tests): login online/logout/credenciales inválidas, autorización por rol (`ADMINISTRADOR`/`CAJERO`/cliente), catálogo→carrito→checkout→pedido, POS con apertura de caja, venta en efectivo con nota extra, tarjeta, transferencia, fiado, corte y cierre, cancelación de venta con motivo, fiados (filtros, abono, historial) y CRUD de producto con carga de imagen.
- Los flujos SQLite nativos (login offline, cola offline, sync/conflicto) se validan con Karma (`auth.service.spec.ts`, `sync.service.spec.ts`) y la integración real con DynamoDB Local; la ejecución en dispositivo real sigue en la checklist de Fase 6.

### 2. Contratos y observabilidad
- `/health` devuelve `{ status: 'ok', version }`; `backend/scripts/build-lambda.js` compila con esbuild `target=node24` e inyecta `__BUILD_VERSION__` = `1.0.0+<gitSha>` (o `APP_VERSION`), eliminando el commit hardcodeado.
- Logger JSON del backend centralizado en `utils/logger.ts` con `requestId`, redacción de claves sensibles y sin stack/PII. Los logs de frontend de FCM ya no imprimen tokens, payloads ni errores crudos.
- Contratos Zod cubiertos en `backend/tests/contracts/schemas.contract.spec.ts` con los payloads reales de frontend (login, pedido, venta, caja, producto, fiado).

### 3. Limpieza de legacy
- Eliminados del repo: `database/*.sql`, `backend/migrations/`, `backend/vercel.json`, `backend/api/`, `backend/public/`, imágenes locales `backend/uploads/` (ya servidas por S3/CloudFront OAC), `backend/src/db/partiql.service.ts` (Fase 6) y las copias locales con PII `backups/dynamodb/` y `backups/s3-uploads/`. Se conservan `backups/keys`, `tfstate`, `releases` y `evidence`.
- `compose.yaml` añade DynamoDB Local para desarrollo; README documenta alta local reproducible, variables y comandos de verificación.

### 4. Dependencias, Dependabot y auditoría
- Actualizados Angular 20.3.36, `@angular/cli`/`@angular-devkit/build-angular` 20.3.43, Capacitor `@capacitor/{core,android,cli}` 8.7.1 (corrige CVE crítico de proxy nativo), Firebase 13.5.1 y override `websocket-driver@0.8.3`.
- CI ejecuta `npm audit --omit=dev --audit-level=high` en frontend y `npm audit --audit-level=high` en backend; ambos pasan. El árbol completo de herramientas de build Angular 20 todavía muestra avisos high de dev (proxy/tar) que requieren Angular 22 (Fase 8), por lo que no bloquean el runtime; Dependabot los rastreará.
- `.github/dependabot.yml` agrupa actualizaciones semanales npm/Angular/Capacitor/Firebase, backend, GitHub Actions y Terraform.

## Consecuencias

- Nuevo job CI `e2e` con artefactos en fallo; `npm run verify` ampliado no ejecuta E2E (se ejecuta `npm run e2e` o CI).
- `npm run e2e` requiere `npm run build` previo (el servidor estático sirve `www/`).
- SNS/AWS Budget siguen definidos en Terraform con `ops_profile="free"` por defecto y pendientes de activación.
