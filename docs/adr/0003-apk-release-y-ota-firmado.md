# ADR 0003 — APK release firmado, hardening Android y OTA con firma RSA-PSS

- **Fecha:** 2026-12-16
- **Estado:** Aceptado (Fase 3 del `docs/plan-endurecimiento.md`)
- **Contexto:** la app se publicaba como APK debug (`usesCleartextTraffic=true`, `allowBackup=true`, WebView depurable, sin minificar) y las actualizaciones OTA descargaban un ZIP sin firma ni checksum verificable. Además, el servicio OTA recargaba la app en caliente aunque hubiera una venta o caja abierta.

## Decisión

### APK release y firma

- La firma release usa un keystore PKCS12 propio en `android/keystore/tienda-release.p12`, con credenciales en `android/keystore.properties`. Ambos rutas están ignoradas por git; el script `scripts/setup-release-keystore.ps1` crea el keystore y deja copia local en `backups/keys/` (también ignorada). El dueño debe respaldar keystore y contraseñas en su gestor de contraseñas: perder el keystore impide publicar actualizaciones instalables sobre la misma app.
- `android/app/build.gradle` lee `versionCode`/`versionName` de `android/version.properties` (fuente única, incrementar `VERSION_CODE` en cada release), configura `signingConfigs.release` (también admite variables `ANDROID_KEYSTORE_*` para CI con secretos) y falla de forma explícita si se intenta compilar release sin firma.
- `buildTypes.release` activa R8 (`minifyEnabled`), `shrinkResources` y reglas ProGuard (`proguard-rules.pro`) que preservan plugins Capacitor comunitarios, SQLCipher, MLKit, Firebase y clases serializadas.
- `AndroidManifest.xml` principal fija `allowBackup=false`, `fullBackupContent=false` y `usesCleartextTraffic=false`. El overlay `src/debug/AndroidManifest.xml` solo permite HTTP en builds debug para desarrollo local contra la API LAN; release mantiene cleartext bloqueado.
- `capacitor.config.ts` es seguro por defecto: `androidScheme: 'https'`, sin `cleartext`, sin `allowMixedContent` y `webContentsDebuggingEnabled: false`. Solo con `CAPACITOR_DEV=true` se habilita HTTP/debug para desarrollo.
- `scripts/deploy-apk.ps1` compila `assembleRelease`, verifica con `apksigner verify --verbose --print-certs` (esquema v2/v3), comprueba con `aapt` que el APK no sea debuggable y que el manifiesto tenga `allowBackup=false` y `usesCleartextTraffic=false`, resuelve bucket/distribución/dominio con `terraform output` sobre el state remoto (desde Fase 6; antes leía `terraform/terraform.tfstate`), sube el APK a `/downloads/tienda-donapaty.apk` y a una copia versionada, invalida `/downloads/*` y guarda copia local en `backups/releases/`. Tiene `-VerifyOnly` para validar un APK local sin subirlo.

### OTA firmado

- Par de llaves RSA-2048 con `scripts/generate-ota-keys.js`: la llave privada queda fuera de git en `backups/keys/ota-private.pem` (o `OTA_PRIVATE_KEY_PATH`); la pública se incrusta en `src/environments/ota-public-key.ts` (SPKI PEM para WebCrypto y PKCS#1 PEM para `CapacitorUpdater.publicKey`).
- `scripts/package-ota.js` exige `www/index.html`, llave privada y `CLOUDFRONT_URL` HTTPS válido; genera `bundle-<version>.zip` con versión UTC `YYYYMMDD.HHMMSS`, calcula `sha256` del ZIP, construye un mensaje canónico con versión, URL, hash, datos de APK, `requiereReinstalacion` y `mandatory`, y firma con RSA-PSS-SHA256 (`saltLength` = digest). `version.json` incluye `sha256`, `signatureAlgorithm: 'RSA-PSS-SHA256'` y `signature`; limpia bundles locales anteriores.
- `CapacitorUpdater.publicKey` (PKCS#1) obliga a que toda descarga nativa incluya `checksum`; el plugin rechaza el bundle si el SHA-256 calculado del ZIP no coincide exactamente con el manifiesto.
- `LiveUpdateService` verifica la firma RSA-PSS del manifiesto con WebCrypto antes de confiar en él, valida que las URLs sean HTTPS del mismo origen CloudFront y estén bajo `/updates/` o `/downloads/`, pasa `checksum: manifest.sha256` a `CapacitorUpdater.download`, y vuelve a comparar el checksum devuelto antes de guardar el bundle como pendiente.
- **Sin recargas en caliente:** en Android nunca se llama a `CapacitorUpdater.reload()` tras descargar. El bundle verificado queda como pendiente (`localStorage` + estado `pending` del plugin) y se activa con `CapacitorUpdater.set()` únicamente en el siguiente arranque en frío (`init()` se detiene tras aplicarlo). Así no se interrumpe una venta ni una caja abierta. Los bundles `pending`/`error` obsoletos se eliminan de forma oportunista.
- `scripts/deploy-frontend.ps1` falla si falta la llave privada OTA, valida que `version.json` tenga sha256/firma, sincroniza `www/` con S3 (`--delete` conservando `downloads/*`, con lo que se eliminan bundles viejos) e invalida CloudFront (`/*`).

## Consecuencias

- **Corte debug→release:** el APK release tiene firma distinta al debug, por lo que Android no permite actualización sobre la instalación debug. Antes de desinstalar, cada dispositivo debe sincronizar todas sus ventas/colas offline; después se desinstala debug y se instala el release. Está documentado en `docs/runbook-apk-release.md`.
- **Rotación de llaves OTA:** rotar la llave privada requiere publicar primero un APK nuevo que incluya la nueva clave pública; los APK antiguos rechazarán manifiestos firmados con la llave nueva (comportamiento deseado ante compromiso, pero exige reinstalación coordinada).
- **Respaldo:** keystore release, credenciales y llave privada OTA no están en git; el respaldo cifrado es responsabilidad del dueño.
- **Validación en dispositivo:** el build release, firma y verificaciones estáticas se comprueban en local/CI; la prueba funcional en dispositivo real (login biométrico, SQLCipher, escáner, notificaciones, OTA aplicado en arranque y rechazo de manifiesto manipulado) debe completarse con el checklist del runbook.
