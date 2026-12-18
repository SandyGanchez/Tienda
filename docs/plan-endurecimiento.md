# Plan maestro por fases — Endurecimiento, refactor y evolución (Tienda Doña Paty)

> Fecha: 2026-12-16
> Estado: aprobado. **Fase 0 (respaldos verificados) y Fase 1 (línea base, lint/format, CI) completadas el 2026-12-16.** Línea base en tag `baseline-20261216` (PR #33). **Fase 2 (identidad/sesión offline/SQLite cifrado) implementada en el PR de la rama `feat/fase2-auth-segura`** — ver `docs/adr/0002-identidad-offline-y-sesion-segura.md`. **Fase 3 (APK release firmado, hardening Android y OTA firmado) implementada en la rama `feat/fase3-apk-release-ota`** — ver `docs/adr/0003-apk-release-y-ota-firmado.md` y `docs/runbook-apk-release.md`; build release v1.1.0 (build 2) compilado y verificado localmente (firma v2, no-debuggable, sin backup/cleartext), pendiente validación funcional en dispositivo real y corte operativo debug→release. **Fase 4 (secretos fail-fast, uploads S3 prefirmados sin disco, bucket privado + CloudFront OAC) implementada en la rama `feat/fase4-secretos-uploads-oac`** — ver `docs/adr/0004-secretos-uploads-y-oac.md` y `docs/runbook-uploads-oac.md`; `npm run verify` verde (Jest 40 suites/317 tests), imágenes legacy copiadas 174/174 a `uploads/...` y 164/164 referencias verificadas, Terraform importado/plan revisado sin destroys (1 alta OAC, 7 updates in-place); pendiente aplicar Terraform + desplegar backend/frontend/APK en ventana coordinada y re-login general por rotación de JWT. FCM se queda local por decisión del dueño. Siguiente: Fase 5.
> **Estado Fase 5 (implementación):** rama `feat/fase5-correctitud-sucursal-dinero`; ver `docs/adr/0005-correctitud-sucursal-dinero-y-pedidos.md` y `docs/runbook-verificacion-fase5.md`. Implementado: paginación `queryPage`/`queryAll` con cursor y tope defensivo, sucursal única `DEFAULT_SUCURSAL_ID` (backend/Terraform/frontend) sin `idSuc || 1`, tipo único `Rol` sin default admin, dinero en centavos, `BatchGet` + condición atómica de stock + idempotencia transaccional en ventas, cancelación atómica, resumen de caja desde persistidos con `descuadres`, limpieza local acotada e idempotente de pedidos expirados sin efecto crítico en GET, pedidos divididos en casos de uso + máquina de estados pura, `AppError` + Zod en todas las rutas y 0 `any` en `backend/src`. Pruebas: unitarias + integración DynamoDB Local en Docker en CI. **Pendiente operativo:** `terraform apply`, deploy backend/frontend/APK y pruebas en navegador/dispositivo real (instrucción del dueño: al final).

> **Estado operativo post-apply (2026-12-17):** aplicado Terraform en producción con `ops_profile="free"` (**4 altas, 11 cambios, 0 destroys**), seguido del hotfix PR #43 (handler Lambda async compatible Node 24 y drift TLS de CloudFront) y del despliegue de backend (`1.0.0+82cdfd4`), frontend Angular/OTA y APK release v1.1.0 (build 2). `terraform plan` posterior: **sin cambios**. **Pendientes:** validación en dispositivo real (sin dispositivo ADB conectado al cierre), activar `ops_profile="basic"` (SNS/Budget) solo si el dueño lo decide, configurar secretos AWS de GitHub Actions para `terraform plan` y branch protection con token admin, y comunicar re-login general por rotación de `JWT_SECRET`/`HASHIDS_SALT`.

> **Estado Fase 7 (implementación):** rama `feat/fase7-e2e-observabilidad-limpieza` (PR #42); ver `docs/adr/0007-pruebas-e2e-logs-limpieza-fase7.md`, `docs/adr/0008-angular-sin-ionic-modernizacion.md` y `docs/runbook-verificacion-fase7.md`. Implementado: Playwright E2E (11 tests con build producción y API `/api` simulada), contratos Zod, Karma ampliado (105 tests incluyendo sync/conflicto), `/health` con versión real `package.json+gitSha` inyectada por `build-lambda.js`, logs de tokens FCM eliminados, limpieza de legacy (`database/`, `backend/migrations`, `vercel.json`, `api/`, `public/`, `backend/uploads`, `partiql.service.ts`, PII local en `backups/`), alta local con `compose.yaml`, actualización Angular 20.3.36/Capacitor 8.7.1/Firebase 13.5.1, Dependabot y auditoría en CI. **Estado operativo:** ver nota post-apply 2026-12-17; siguiente Fase 8 (Angular sin Ionic).

> **Estado Fase 6 (implementación):** rama `feat/fase6-terraform-cloudfront-api-ops`; ver `docs/adr/0006-terraform-remoto-cloudfront-api-y-ops.md` y `docs/runbook-verificacion-fase6.md`. State migrado a backend remoto S3 (SSE-S3/BPA/versionado) + lock DynamoDB, imports de log group/versionado/SSE sin destroys, plan de solo lectura por defecto **4 altas / 12 cambios / 0 destroys**, CI con `fmt/validate/plan`. Express normaliza `/api` con CORS exacto en producción, límite JSON 256 KB y logs JSON; CloudFront `/api/*` same-origin, OAC/uploads, CSP/headers y TLSv1 con certificado por defecto (TLS 1.2+ requiere dominio propio + ACM), buckets y caché correctos; Lambda `nodejs24.x` con IAM mínimo, logs con retención; SNS/alarmas/Budget definidos en Terraform por perfiles `ops_profile`: `free` (default, sin SNS/Budget/alarmas, pendientes) y `basic` (activa SNS + alarmas + Budget); frontend usa `/api` relativo (web) o CloudFront `/api` con hostname en Capacitor. **Estado operativo:** ver nota post-apply 2026-12-17; SNS/Budget siguen pendientes con perfil `free`.

> Regla de oro: ninguna fase avanza si la anterior no cumple su Definition of Done (DoD) y no existe backup verificado. Cada PR es pequeño, reversible y con tests.
> Protección de ramas: reglas versionadas en `.github/branch-protection.json` (checks de CI, PR obligatorio, sin force-push). Pendiente de aplicar en `develop`/`main` con un token con permiso de administrador del repo; el token actual solo tiene permiso `WRITE` y GitHub responde 404 al endpoint de protección.

> **RECORDATORIO FASE 4 (estado al iniciar Implementación):** el dueño ya rotó `JWT_SECRET` y `HASHIDS_SALT` en `terraform/terraform.tfvars` local (no versionado) y se eliminaron los defaults del repo; **pendiente aplicar Terraform/desplegar para que el Lambda producción deje de usar los defaults antiguos** y avisar re-login general. **Decisión del dueño (2026-12-16):** FCM se queda **local por el momento**; no se migra a SSM Parameter Store en Fase 4 (diferido).

## Decisiones cerradas con el dueño

- **Bucket de frontend:** sin backup y sin versionado (es un build reproducible).
- **Respaldo DynamoDB:** debe ser portable a una DynamoDB externa (export `DYNAMODB_JSON` + script de restauración a tabla/cuenta destino configurable).
- **Rotación de secretos (Fase 4):** se difiere hasta Fase 4; el dueño rotará manualmente `JWT_SECRET` y `HASHIDS_SALT` (están activos desde los defaults de `terraform/variables.tf` en el repo). Dejar recordatorio en Fase 4.
- **FCM:** **actualización Fase 4 (2026-12-16):** por decisión del dueño, FCM se queda local por ahora (archivo `backend/src/config/fcm-credentials.json` o `FCM_CREDENTIALS_JSON` en Lambda); **no se migra a SSM en Fase 4**. La idea original de SSM SecureString queda diferida para una fase posterior.
- **Uploads:** servir por CloudFront + OAC reutilizando la distribución existente (coste fijo $0). Bucket de uploads privado y gestionado en Terraform.
- **Sucursal:** una sola sucursal por ahora. `DEFAULT_SUCURSAL_ID=1` en `.env`/Terraform/frontend; eliminar todos los `|| 1` dispersos.
- **Pedidos expirados:** sin EventBridge. Limpieza local acotada e idempotente dentro de los flujos de pedidos.
- **Frontend:** sin dominio propio; seguir con dominio `*.cloudfront.net`. Sin ACM/Route53.
- **API web y app nativa:** web usa `/api` relativo a CloudFront; Android usa `API_BASE_URL` a CloudFront `/api` con origen propio `https://app.donapaty.local` incluido en la allowlist CORS/S3 (sin `CapacitorHttp`).
- **WAF:** excluido (coste $5/mes). Usar throttling nativo de API Gateway HTTP API (gratis).
- **Lambda:** Node 24 LTS (`nodejs24.x`, o 26 si AWS ya lo soporta al implementar). Sin X-Ray.
- **CloudWatch/SNS:** solo dentro de free tier (≤10 alarmas, retención corta de logs, SNS email con owner configurable).
- **Frontend framework (Fase 8):** se queda Angular y se elimina Ionic por completo. Se ejecuta la opción 8.2: modernización Angular (standalone, signals, zoneless, nuevo builder, UI kit propio con Tailwind) y división de páginas gigantes. Sin React.

## Costes fijos objetivo: $0

| Servicio | Coste fijo |
|---|---|
| CloudFront (actual + `/api` + OAC) | $0 fijo (free tier) |
| SSM Parameter Store SecureString | $0 |
| CloudFront Response Headers Policy | $0 |
| API Gateway throttling nativo | $0 |
| CloudWatch ≤10 alarmas + SNS email | Free tier |
| Sin WAF, Secrets Manager, ACM/Route53, EventBridge, X-Ray, KMS CMK | $0 |
| S3 backup + exports DynamoDB | Solo centavos por GB almacenado |

---

## Fase 0 — Respaldos y restore drill (BLOQUEANTE, antes de tocar código)

Objetivo: copia verificada y portable de DynamoDB, de uploads y de configuración/secretos locales.

1. **0.1 Verificación previa:** identidad AWS (`aws sts get-caller-identity --profile terra-profile`), tabla `tienda-donapaty-table-production`, bucket `tienda-donapaty-uploads`, región `us-east-1`; confirmar PITR activo; congelación operativa durante la ventana.
2. **0.2 Bucket de respaldo:** `tienda-donapaty-backups-<account-id>` privado (Block Public Access total, SSE-S3 AES256, política deny no-TLS, lifecycle para expirar backups viejos). Prefijos `dynamodb-exports/<ts>/`, `uploads/<ts>/`, `config/<ts>/`. **No se respalda ni versiona el bucket de frontend.**
3. **0.3 DynamoDB portable:**
   - Backup on-demand nativo (`create-backup`) → esperar `AVAILABLE` (restauración rápida misma cuenta/región).
   - Export completo a S3 (`export-table-to-point-in-time`, `DYNAMODB_JSON`) → esperar `COMPLETED`.
   - Script `backend/scripts/restore-dynamodb-export.js` (Node + AWS SDK v3): restaura el export a una tabla destino configurable (crea la tabla con PK/SK/GSI1/GSI2 si se pide; `BatchWriteItem` de 25 con reintentos de `UnprocessedItems`; parámetros `--profile`, `--region`, `--table`, `--export-prefix`, `--dry-run`). Permite migrar los registros a una DynamoDB externa.
   - Corregir `scripts/backup-all.ps1` (abortar si falla el backup nativo, sin splatting roto, manifiestos/checksums, sin dumps locales en claro).
4. **0.4 Respaldo S3 (solo uploads) + configuración:**
   - Copia server-side de `tienda-donapaty-uploads` a `uploads/<ts>/` (sin `--delete`) con manifiesto de origen/destino (Key, Size, ETag), comparación de conteos/bytes y verificación SHA-256 por muestreo de objetos.
   - Respaldar en `config/<ts>/` archivos locales sensibles: `backend/.env`, `terraform/terraform.tfvars`, `terraform/terraform.tfstate`, `backend/src/config/fcm-credentials.json` (bucket privado cifrado SSE-S3), con manifiesto de hashes.
   - Los antiguos backups locales en claro (PII en `backups/`) no deben permanecer sin cifrar.
5. **0.5 Prueba de restauración real:** restaurar el export a una tabla separada (idealmente cuenta/perfil externo; si no, `restore-test-<ts>` en la misma cuenta), comparar conteos por prefijo de `PK` (`SUC#`, `CLI#`, `EMP#`, `COUNTERS`, `IDEMP#`, etc.) y 20 ítems de muestra, validar lectura de un objeto del backup S3, borrar la tabla temporal y documentar RTO/RPO en `docs/runbook-backups.md`.

**DoD Fase 0:** backup nativo `AVAILABLE`; export `COMPLETED`; restauración portable probada y verificada; backup de uploads con manifiesto coincidente y muestras verificadas; configuración/secretos respaldados; runbook escrito; bucket frontend explícitamente fuera.

---

## Fase 1 — Repo, línea base y CI (puntos 1 y 6)

- Rama `chore/baseline-hardening` desde `develop`; commit del WIP (70 modificados + untracked `biometric.service.ts`, `startup/`, `package-ota.js`; PDF/reporte a decisión), PR a `develop`.
- `.gitattributes` (LF) + `.git-blame-ignore-revs`; Prettier sobre `src`, `backend/src`, `backend/tests`; corregir los 102 errores de lint (incluidos `==`/`!=` en plantillas y `prefer-inject`).
- `jszip` como dependencia directa (o reemplazo mantenido) para `package-ota.js`.
- Scripts raíz `verify`, `test:backend`, `typecheck:backend`, `format:check:backend`; corregir `author`/`description`.
- GitHub Actions: backend (`npm ci`, `tsc --noEmit`, Jest), frontend (`lint`, `build`, Karma headless cuando aplique), `gitleaks`, cache npm.
- Branch protection (`gh api`): PR obligatorio, checks verdes, sin force-push.
- Tag `baseline-YYYYMMDD`.

**DoD:** clone limpio con `npm ci && npm run verify` verde; lint 0; CI bloqueante; sin secretos ni archivos críticos untracked.

---

## Fase 2 — Identidad, sesión offline y SQLite seguro (punto 2)

- Eliminar `sembrarAdminOffline()` y migrar `usuarios_offline` con versionado de esquema (`PRAGMA user_version`/tabla migraciones), preservando ventas, caja, cola `cola_sync` y pedidos offline. Invalidar hashes SHA-256 antiguos; re-login online obligatorio una vez.
- KDF moderno con interfaz `CredentialVerifier` (PBKDF2-SHA256 WebCrypto con salt 16B y ≥210k iteraciones o Argon2id si se valida en dispositivo); eliminar `hashTexto` con fallback a texto plano y la comparación directa con contraseña.
- Sesión discriminada `{modo:'online',token,empleado} | {modo:'offline',empleado,expiraEn}`; `AuthInterceptor` solo adjunta JWT real; separar clientes/interceptores empleado vs cliente; sin retener contraseña en memoria (`credencialesOffline` fuera); sync solo con JWT online válido (re-login al reconectar).
- Biometría: no restaurar sesión/token antes de validar biometría; token en almacenamiento seguro (Keystore) en Android; evaluar plugin compatible Capacitor 8.
- SQLite con SQLCipher (`encrypted`), clave aleatoria protegida por Keystore; plan de migración de BD sin cifrar sin perder cola pendiente.
- Backend identidad: eliminar `|| 'ADMINISTRADOR'` en auth middleware/service (403 si no hay cargo válido), tipo `Rol` central; JWT más corto + refresh rotativo o `tokenVersion` (decidir en implementación según impacto offline); tests de autorización.

**DoD:** instalación nueva sin login offline con `admin@tienda.com`; cero comparaciones/plaintext; SQLite ilegible sin clave; migración preserva datos; tests KDF/migración/sesión/rol; E2E login online→offline→sync.

---

## Fase 3 — APK release, hardening Android y OTA firmado (punto 3)

- Keystore release en gestor de contraseñas + copia cifrada; `keystore.properties` fuera de git; `signingConfigs.release`; `versionCode`/`versionName` únicos e incrementales.
- **Corte debug→release:** coordinar sincronización total de colas offline en dispositivos actuales → desinstalar debug → instalar release (firmas distintas no permiten update encima). Documentar.
- `buildTypes.release`: R8/minify/shrink + reglas ProGuard para plugins Capacitor probadas en dispositivo.
- `AndroidManifest`: `allowBackup="false"`, quitar `usesCleartextTraffic`.
- `capacitor.config.ts` por entorno: prod sin `cleartext`, sin `allowMixedContent`, `webContentsDebuggingEnabled:false`, `androidScheme:'https'`.
- `deploy-apk.ps1` a `assembleRelease`, verificación `apksigner verify` + `aapt dump badging` (sin debuggable), sin IDs hardcodeados, invalidación `/downloads/*`, eliminar `app-debug.apk` raíz.
- OTA: SHA-256 en `version.json`, firma del bundle/manifiesto con clave privada fuera del repo + clave pública en config Capgo; versión con segundos/build; validar antes de `next`; no hacer `reload` con carrito/caja abiertos (solo al reiniciar o sin operación); limpieza de bundles viejos; probar rechazo de bundle manipulado.

**DoD:** APK release firmado no debuggable sin backup/cleartext; sin APK debug público; OTA íntegro y rechaza manipulación; reload no interrumpe operación; migración ejecutada.

> **Estado Fase 3 (implementación):** rama `feat/fase3-apk-release-ota`; ver `docs/adr/0003-apk-release-y-ota-firmado.md` y `docs/runbook-apk-release.md`. Verificado localmente: `assembleRelease` con R8/firma (v1.1.0/build 2, esquema v2, no-debuggable, `allowBackup=false`, `usesCleartextTraffic=false`), `package-ota.js` con `sha256` + firma RSA-PSS verificada, 94 tests Karma (incluye rechazo de manifiesto/URL/checksum manipulados) y `npm run verify` verde. **Pendiente operativo:** ejecutar `deploy:apk`/`deploy:frontend` (reemplazar el APK debug público y publicar OTA firmado), coordinación del corte debug→release (sync total de colas, desinstalar debug, instalar release) y checklist de validación en dispositivo real (sección 7 del runbook). No se publicó nada en AWS desde esta fase.

---

## Fase 4 — Secretos, uploads sin `/tmp`, S3 privado por CloudFront OAC (punto 4)

- **4.1 Secretos**
  - Quitar defaults de `terraform/variables.tf` (jwt, hashids, google secret) con `validation` + `sensitive`.
  - **RECORDATORIO OBLIGATORIO — ROTACIÓN MANUAL DEL DUEÑO:** `JWT_SECRET` y `HASHIDS_SALT` están activos desde los defaults del repo. En esta fase el dueño debe rotarlos manualmente en `terraform/terraform.tfvars` local (no versionado) y, si aplica, `.env` local; desplegar; avisar re-login general por invalidación de JWT; verificar que `HASHIDS_SALT` no rompa IDs ofuscados persistidos. **No olvidar pedirlo al llegar a Fase 4.**
  - **FCM (DIFERIDO por decisión del dueño 2026-12-16):** se queda local por el momento; no se crea `aws_ssm_parameter` ni se elimina `FCM_CREDENTIALS_JSON` del Lambda en esta fase.
  - `env.ts` fail-fast para requeridos (sin fallbacks); actualizar `.env.example` quitando Neon/Postgres/DATABASE_URL.
- **4.2 Uploads**
  - Eliminar en producción `POST /productos/:id/imagen`, `POST /cliente/pedidos/:id/comprobante`, `multer` local y lecturas `resolverComprobantePrivado`/`sendFile` de `/tmp`.
  - Flujo único presign a S3 + confirmación: política con límite de tamaño/MIME, verificación `HeadObject`, validación de que la `key` pertenece al prefijo y al recurso/usuario/pedido, borrado del objeto anterior al reemplazar.
  - Frontend sin fallback silencioso a `/imagen`; mostrar error real. Despliegue compatible: backend con presign → frontend sin fallback → retiro de endpoints legacy.
- **4.3 CloudFront OAC para uploads**
  - Bucket `tienda-donapaty-uploads` gestionado en Terraform (importar antes, `prevent_destroy`), privado, BPA, SSE-S3, CORS restringido a orígenes propios, OAC en la misma distribución CloudFront existente (coste fijo $0), behaviors `/uploads/productos/*` y `/uploads/tienda/*` (públicos cacheados); comprobantes nunca por CloudFront (solo backend autenticado + URL prefirmada).
  - `ImagenesService` usa `UPLOADS_CDN_URL` (no bucket S3 hardcodeado) y normaliza URLs antiguas guardadas en DynamoDB a CloudFront; comprobar imágenes existentes.
- **4.4 Headers de seguridad** (se implementan con Terraform en Fase 6): CSP compatible con Angular AOT/Firebase SW/presigned PUT, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`.

**DoD:** sin secretos por defecto en repo; arranque falla sin requeridos; `jwt_secret`/`hashids_salt` rotados (responsable: dueño; valores en `terraform.tfvars` local, pendiente aplicar/desplegar para reemplazar defaults activos en Lambda); FCM queda local por decisión del dueño (SSM diferido); cero escrituras a disco en prod; presign valida propiedad/MIME/tamaño; imágenes por CloudFront bucket privado; comprobantes no públicos.

> **Estado Fase 4 (implementación):** rama `feat/fase4-secretos-uploads-oac`; ver `docs/adr/0004-secretos-uploads-y-oac.md` y `docs/runbook-uploads-oac.md`. Verificado localmente: `npm run verify` verde (Jest 40 suites/317 tests + Karma 101/101 incluyendo fail-fast de env, presign firmado, ownership/HeadObject, endpoints legacy 404 y ausencia de fallback en frontend), migración aditiva de 174 imágenes legacy a `uploads/...` (0 errores) + verificación DynamoDB 164/164, prueba real S3 de PUT prefirmado (200 con Content-Length/Content-Type firmados; 403 al alterar longitud), bucket y recursos S3 importados a Terraform con plan revisado (1 alta OAC, 7 updates in-place, 0 destroys). **Pendiente operativo:** respaldar `terraform.tfvars` (ya cubierto por Fase 0/config), compilar Lambda (`npm --prefix backend run build:lambda`), aplicar Terraform y desplegar backend+frontend+APK en ventana coordinada (privatea bucket y rota JWT: avisar re-login general), y validar subidas/preflight CORS/descarga de comprobantes en navegador y dispositivo real.

---

## Fase 5 — Correctitud, sucursal única, dinero y consistencia (punto 5)

- **5.1 Paginación DynamoDB:** `queryAll` con `ExclusiveStartKey` y tope defensivo; `queryPage` con contrato claro; actualizar todos los listados; tests con páginas múltiples + integración DynamoDB Local en Docker.
- **5.2 Sucursal única desde `.env`:** `DEFAULT_SUCURSAL_ID=1` en `backend/.env.example`, entorno Lambda (Terraform) y environment frontend si aplica; un único módulo de configuración tipado que valide el valor; eliminar `idSuc || 1` y hardcodes `1` en productos, caja, empleados, fiados, ventas, auth y security. Claves `SUC#<idSuc>` se conservan para futuro multi-sucursal.
- **5.3 Roles:** tipo único `Rol`, sin default admin; tests de autorización por endpoint y por rol.
- **5.4 Dinero/stock/transacciones:**
  - `money.ts` en centavos con política de redondeo centralizada y tests.
  - `crearVenta`: `BatchGet` de productos, validación explícita del límite de 100 ítems, condición atómica de stock (`existenciaPro >= :cantidad`), idempotencia `IDEMP#uuid` dentro de la misma transacción con `attribute_not_exists`.
  - `cancelarVenta`: reversión atómica de stock/totales; tests doble cancelación.
  - Resumen de caja desde ventas/movimientos persistidos (acumuladores como caché verificada, sin `Math.max` que oculte descuadres).
  - **Pedidos expirados sin EventBridge:** limpieza local acotada e idempotente al inicio de flujos de pedidos (condición `estado=PENDIENTE AND expiraEn<=ahora`, batch limitado); sin efecto secundario crítico en GET; tests de concurrencia.
- **5.5 SOLID/consistencia:** sustituir `any` en archivos tocados; interfaces reales en fronteras e inyección explícita; controladores delgados; dividir `pedidos.service.ts` en casos de uso con máquina de estados pura; errores tipados + middleware; Zod en todas las rutas (body/query/params); tipos compartidos `shared/`.

**DoD:** listados no se truncan; `grep` sin `idSuc || 1` ni default admin; tests aislamiento/roles/stock/idempotencia/caja/limpieza local; cambios sin `any`; contratos API compatibles.

> **Estado Fase 5 (implementación):** ver `docs/adr/0005-correctitud-sucursal-dinero-y-pedidos.md`. Paginación DynamoDB con `queryPage`/`queryAll`, sucursal única por `DEFAULT_SUCURSAL_ID`, rol `Rol` único, `money.ts` en centavos, ventas con `BatchGet`/condición de stock/idempotencia transaccional, caja sin `Math.max`, limpieza de pedidos vencidos local acotada e idempotente, pedidos por casos de uso y Zod/AppError en rutas, 0 `any` en `backend/src`. Tests unitarios + integración DynamoDB Local en Docker (CI). Apply/deploy pendientes al final por instrucción del dueño.

---

## Fase 6 — Terraform endurecido, CloudFront `/api` same-origin y operación $0 (punto 7)

- **6.1 Estado remoto/proceso:** backend S3 (SSE-S3, BPA) + lock en DynamoDB (coste centavos/mes), migrar con `init -migrate-state`; sacar perfil hardcodeado; lockfile versionado; CI `fmt/validate/plan`; `prevent_destroy`; importar uploads bucket/config existentes antes de cambios; nunca recrear recursos productivos.
- **6.2 Buckets/CloudFront $0:**
  - Frontend bucket: **sin versionado** (quitar configuración/`Suspended`), sin dominio propio (seguir `*.cloudfront.net`), sin ACM/Route53.
  - Uploads bucket: versionado activado + lifecycle noncurrent 30 días (bajo coste, protege imágenes), SSE-S3, OAC en distribución existente.
  - CloudFront: TLS del certificado por defecto (AWS fuerza TLSv1; TLSv1.2+ requiere dominio propio + ACM), response headers policy con CSP/HSTS/seguridad, cacheo correcto (`index.html` sin caché; assets con hash sí).
  - Sin WAF, sin Secrets Manager, sin KMS CMK, sin EventBridge, sin X-Ray, sin AWS Backup de pago.
- **6.3 IAM mínimo:** DynamoDB sin `Scan`/`PartiQL*`/acciones no usadas solo tabla+índices; S3 acotado a prefijos del bucket uploads; FCM local sin SSM por ahora (si el dueño decide migrar, `ssm:GetParameter`/`kms:Decrypt` al parámetro exacto); logs solo su grupo.
- **6.4 Same-origin CloudFront para API (web y Capacitor):**
  - Nueva behavior `/api/*` en la distribución existente apuntando a API Gateway HTTP API. Express normaliza el prefijo `/api` (compatibilidad dual con rutas antiguas durante transición) → cero coste y sin CloudFront Function.
  - Frontend web usa base `https://<cloudfront>/api` (relativa en runtime); dev mantiene `http://192.168.1.4:3000`.
  - Capacitor: front servido local desde `www/`; `API_BASE_URL` apunta a CloudFront `/api` y el WebView usa origen nativo propio `https://app.donapaty.local` (`server.hostname = app.donapaty.local`, `androidScheme: https`) incluido en la allowlist CORS exacta de API Gateway/Lambda y S3. No usar el dominio CloudFront como `server.hostname` (Capacitor intercepta ese host y rompe `/api` e imágenes); sin `CapacitorHttp` (ver ADR 0009).
  - Express CORS: sin wildcard `*.cloudfront.net` ni `192.168.*` en producción (solo dev); API Gateway sin `localhost` en prod, allowlist exacta.
  - Sin WAF: throttling nativo de API Gateway HTTP API (stage/route) y `express.json({limit})` reducido; rate-limit app queda como apoyo dev.
- **6.5 Lambda/ops $0:**
  - Runtime Node 24 LTS (`nodejs24.x`) (o 26 si AWS ya lo soporta al implementar), actualizar `esbuild` target y dependencias; sin X-Ray.
  - Logs estructurados con retención corta; ≤10 alarmas CloudWatch (free tier) + SNS topic email con owner configurable (suscripción gratis) para errores Lambda, 5xx, throttles; presupuesto AWS Budget (gratis).
  - PITR DynamoDB mantener; `deletion_protection_enabled = true` (gratis); export portable programado por script (sin AWS Backup de pago) o documentado.

**DoD:** state remoto cifrado/bloqueado; `plan` sin drift/destroys; uploads gestionado privado con OAC; front sin versionado/dominio; IAM simulado sin Scan/PartiQL; `/api` same-origin funcionando en web y en dispositivo Capacitor (o fallback validado); CORS prod exacto; Lambda Node 24/26; alarmas/SNS gratis probadas; coste fijo $0.

---

## Fase 7 — E2E, observabilidad, limpieza y documentación (punto 8)

- Playwright E2E: login online/offline/logout, catálogo→checkout→pedido, POS (caja, ventas todos los métodos, nota extra, cancelación, corte/cierre), offline→sync→conflicto, fiados, admin CRUD+imagen, autorización por rol, CORS.
- Backend integración con DynamoDB Local (Docker) + contract tests Zod; frontend tests de componentes/lógica crítica.
- Logger JSON con `requestId` sin PII/tokens; reemplazar `console.*`; `/health` con versión real de build (sin hardcode `640ef88-v2`).
- Limpiar legacy: `database/*.sql`, `backend/migrations`, `backend/vercel.json`, `backend/api/`, `backend/public/`, `partiql.service.ts` si está sin uso, `app-debug.apk`, PII local de `backups/`; actualizar README (DynamoDB, OAC, OTA firmado, deploy, CI, backups, variables); `docs/` con runbooks y ADRs (auth offline, dinero, sucursal única, Angular sin Ionic, `/api` same-origin).
- Dependabot + `npm audit` en CI.

**DoD:** E2E verdes en CI; integración DynamoDB Local; logs limpios; legacy fuera; README/runbooks/ADRs al día; alta de dev reproducible.

---

## Fase 8 — Angular se queda, fuera Ionic y modernización (punto 9 / opción 8.2)

- **ADR:** Angular 20 + Tailwind UI propia + Capacitor; eliminación total de Ionic.
- **Auditoría inicial:** inventario de todo uso de `ion-*`, `IonicModule`, `ToastController`, `AlertController`, `ModalController`, `IonSearchbar`, `@ionic/pwa-elements`, `@ionic/angular-toolkit`, `ionic.config.json`, `ionicons` y componentes de `SharedModule`.
- **UI Kit propio (Tailwind, `shared/ui/`):** button, input, select, modal (reutilizar `modal-shell`), confirm (reutilizar `confirm-dialog`), toast service propio, sheet, card, spinner, badge, tabs, searchbar, iconos (SVG propios/lucide; retirar ionicons), soporte safe-area; tests unitarios de primitivas.
- **Servicios de UI propios:** `DialogService`/`ToastService`/modal nativos de Angular sin Ionic; `IonicRouteStrategy` fuera; cámara web sin `@ionic/pwa-elements` (input capture/Capacitor Camera).
- **Modernización Angular por feature (mismo PR por slice):**
  - `NgModule` → standalone components; zoneless de Angular 20; builder `@angular/build:application`; signals para estado local; `OnPush`; tipado estricto.
  - Dividir páginas gigantes a componentes presentacionales + servicios/facades de dominio testeables.
  - Orden: shell/layouts + UI kit → páginas públicas (catálogo, carrito, checkout, mis-pedidos, perfil) → admin (home, productos, categorías, marcas, empleados, configuración, ventas, pedidos-online) → POS/offline (cajero, caja, fiados, mermas) al final, con E2E verdes en cada corte.
- **Retiro final:** desinstalar `@ionic/angular`, `@ionic/angular-toolkit`, `@ionic/pwa-elements`, `ionic.config.json`; limpiar `angular.json`/estilos; build final y medición (bundle, páginas >500 líneas, `any`).

**DoD:** `grep` sin `ion-*`/`IonicModule`/`@ionic/angular`; build Angular standalone/zoneless verde; UI kit con tests; E2E verdes; páginas críticas divididas; bundle y deuda medidos antes/después.

**Estado (2026-12-18):** Implementado en la rama `feat/fase8-angular-sin-ionic`; ver `docs/adr/0008-angular-sin-ionic-modernizacion.md` para arquitectura, métricas y deuda remanente.
