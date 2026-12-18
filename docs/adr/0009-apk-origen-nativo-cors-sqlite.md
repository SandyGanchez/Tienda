# ADR 0009 — APK: origen nativo propio en CORS y corrección SQLite

- **Fecha:** 2026-12-18
- **Estado:** Implementado y validado en emulador; pendiente confirmación en teléfono físico.

## Contexto

El APK release v1.1.0 (build 2) falló al probarse en teléfono. En emulador se reprodujeron tres causas:

1. `capacitor.config.ts` fijaba `server.hostname = d1a6rub2w65qdc.cloudfront.net`. Capacitor intercepta ese host para servir assets locales (`WebViewLocalServer`), por lo que las llamadas a `/api/*` y las imágenes remotas del mismo dominio se resolvían localmente (`index.html`/404) en vez de ir a CloudFront.
2. La migración SQLite v1 ejecutaba `idVenta TEXT PRIMARY KEY AUTOINCREMENT`, DDL inválido en SQLite (`AUTOINCREMENT` solo aplica a `INTEGER PRIMARY KEY`), abortando la creación de tablas locales. Además, tras una recarga de WebView por OTA podía quedar una conexión nativa abierta y aparecer `Connection tiendaDB already exists`.
3. Login y shells esperaban campos `nombreSuc/descripcionSuc/logoSuc`, mientras `/public/tienda` devuelve `nombre/descripcion/logo`.

## Decisión

- El WebView Capacitor usa un origen local propio **`https://app.donapaty.local`** (`server.hostname = app.donapaty.local`, `androidScheme: https`), distinto de CloudFront. No se habilita el parche `CapacitorHttp`: las peticiones nativas usan XHR/fetch normales con CORS.
- Terraform añade `native_app_hostname` (default `app.donapaty.local`) a la allowlist exacta de CORS de API Gateway (`aws_apigatewayv2_api`), al `CLIENT_URL` de Lambda y a CORS de S3 uploads, manteniendo el origen web CloudFront.
- SQLite: `ventas.idVenta TEXT PRIMARY KEY` sin `AUTOINCREMENT`; antes de crear la conexión se ejecuta `checkConnectionsConsistency()` para limpiar conexiones nativas huérfanas tras recargas OTA.
- Frontend: login, shell cliente y shell admin consumen `nombre/descripcion/logo` de `/public/tienda`.
- APK release **v1.1.1 (build 3)**; la configuración `CAPACITOR_HTTP` se elimina del build.

## Validación

En emulador Android (`CazadoresPhone`, API 36, Chrome WebView):
- `/api/public/tienda` responde 200 desde el APK con origen `app.donapaty.local` y se muestran nombre/logo/descripción reales.
- Login con credenciales inválidas muestra “Correo o contraseña incorrectos” y el backend registra 401.
- SQLite crea la base cifrada sin el error de `AUTOINCREMENT`; tras aplicar el OTA `20261218.040617` y reiniciar no aparece `Connection tiendaDB already exists`.
- Pendiente: repetir login/venta/offline/sync en teléfono físico del dueño.
