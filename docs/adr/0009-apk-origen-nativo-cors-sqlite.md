# ADR 0009 — APK: origen nativo propio, SQLite y corrección de duplicados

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

## Actualización v1.1.2 (build 4): duplicación de diálogos, logins y avisos

Tras el despliegue de v1.1.1 (build 3), en el teléfono del dueño se reportaron acciones duplicadas: el selector de cuenta de Google aparecía varias veces, el botón de notificaciones abría varias ventanas de permiso y los toasts de error se apilaban. En emulador se reprodujo además que, al arrancar en limpio, aparecía el diálogo de permiso de notificaciones aunque el código de push ya era pasivo.

Causas y decisiones:

- **`@capgo/capacitor-social-login` 8.4.5** podía lanzar una segunda UI de autorización después del sign-in. Se fija **8.7.13** (exacta) y se configura `skipAuthOnlyAuthorizationAfterSignIn: true`; la inicialización y el login quedan single-flight en `GoogleIdentityService`.
- **Doble disparo de login**: `AuthService.iniciarSesionOnline/loginGoogleEmpleado` y `ClienteAuthService.loginGoogle` comparten la promesa en curso para no duplicar POST ni sesiones. `PerfilPage` bloquea reintentos concurrentes de probar/activar notificaciones.
- **Push nativo**: `PushNotificationService` inicializa single-flight, registra listeners Android una sola vez, sincroniza el token single-flight y solo llama `PushNotifications.requestPermissions()` cuando el usuario pulsa activar en Perfil (`forzar=true`). El arranque pasivo solo consulta el estado y no pide permiso.
- **Notificaciones locales de OTA**: `@capacitor/local-notifications` solicita `POST_NOTIFICATIONS` implícitamente en `schedule()` en Android 13+ si el permiso no está concedido. `LiveUpdateService` programa las notificaciones de progreso/cierre solo si `checkPermissions().display === 'granted'`; nunca pide permiso durante una descarga automática. Se inyectan `PUSH_NOTIFICATIONS`/`LOCAL_NOTIFICATIONS` por tokens para poder testear con mocks.
- **Toasts**: `DeduplicatingToastController` reemplaza globalmente a `ToastController`, serializa creaciones y descarta el toast anterior antes de mostrar el nuevo.
- **Versión**: APK **v1.1.2 (build 4)**.

Validación:

- `npm run verify` verde (lint, Prettier, typecheck backend, Jest **52 suites / 386 tests**, build Angular).
- Karma headless: **124/124 SUCCESS** (nuevos tests de single-flight de auth/Google, push, permiso de notificaciones OTA y deduplicación de toasts).
- Emulador Android API 36 con v1.1.2 build 4 instalado en limpio: sin diálogo de permiso al arranque, `POST_NOTIFICATIONS` en `granted=false`, sin avisos `Can request only one set of permissions at a time`; el OTA de producción se descarga como pendiente sin pedir permiso y la pantalla de login con branding queda enfocada.
- Pendiente: confirmar en teléfono físico el login real con Google, login inválido/offline, sync y ausencia de duplicados (si persiste, recoger logcat/grabación y confirmar desinstalación previa de versiones antiguas).
- **Publicado en producción (2026-12-18):** frontend/OTA firmado `20261218.050028` (`/updates/version.json` con `apkVersion=1.1.2`, `apkVersionCode=4`) y APK v1.1.2 build 4 en `/downloads/tienda-donapaty.apk` y `/downloads/releases/tienda-donapaty-1.1.2-4.apk` (52,649,678 bytes; respaldo en `backups/releases/tienda-donapaty-1.1.2-4.apk`). En emulador, instalación limpia del APK publicado descarga el OTA nuevo y lo aplica en el segundo arranque sin diálogo ni petición de permisos (`POST_NOTIFICATIONS granted=false`).

## Actualización v1.1.3 (build 5): APK con Fase 8 y paginación embebidas

- APK **v1.1.3 (build 5)** compilado con el frontend Angular zoneless (sin Ionic) y el catálogo paginado incluidos en `assets/public`, firmado con el keystore release existente y verificado por `deploy-apk.ps1` (firma v2/v3, no-debuggable, `allowBackup=false`, `usesCleartextTraffic=false`).
- Publicado en `/downloads/tienda-donapaty.apk` y copia versionada `/downloads/releases/tienda-donapaty-1.1.3-5.apk` (51,673,685 bytes; respaldo local `backups/releases/tienda-donapaty-1.1.3-5.apk`).
- Manifiesto OTA firmado `20261218.191324` con `apkVersion=1.1.3`, `apkVersionCode=5`, bundle de 5,483,568 bytes y sha256 `06e0cdede3bb88f0f8f4549037d2d79e7d75dfd6be059ebf7a6b28ea05064952`.
- Los dispositivos con build 4 reciben el aviso de reinstalación de APK al detectar `apkVersionCode=5`; las instalaciones limpias del APK publicado ya arrancan con el bundle web vigente sin depender del OTA. La paginación backend sigue siendo compatible con clientes antiguos mediante la respuesta legacy.
