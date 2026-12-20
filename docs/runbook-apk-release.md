# Runbook — APK release y OTA firmado (Fase 3)

## 1. Llaves y secretos locales (una sola vez)

Todos estos archivos están ignorados por git (`backups/`, `android/keystore/`, `*.pem`, `*.p12`, `keystore.properties`). **Respáldalos en tu gestor de contraseñas y no los compartas por chat/correo.**

`backend/scripts/backup-config.js` (invocado por `scripts/backup-all.ps1`) ya incluye en el respaldo cifrado de S3 estos archivos junto con `.env`, `terraform.tfvars`, `fcm-credentials.json` y `android/app/google-services.json`; el respaldo por defecto falla si falta alguno crítico.

| Archivo local                           | Uso                                                | Respaldo                                                             |
| --------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| `android/keystore/tienda-release.p12`   | Firma del APK release                              | Obligatorio (sin él no se pueden publicar actualizaciones de la app) |
| `android/keystore.properties`           | Contraseña/alias del keystore                      | Obligatorio                                                          |
| `backups/keys/keystore-credentials.txt` | Copia de credenciales de firma                     | Mover a gestor de contraseñas                                        |
| `backups/keys/ota-private.pem`          | Firma de manifiestos OTA                           | Obligatorio (o usar `OTA_PRIVATE_KEY_PATH`)                          |
| `src/environments/ota-public-key.ts`    | Clave pública OTA embebida en la app (se versiona) | Se regenera solo con la privada                                      |

Comandos:

```powershell
# Ya ejecutados en esta máquina; en una máquina nueva:
node scripts/generate-ota-keys.js
powershell -ExecutionPolicy Bypass -File scripts/setup-release-keystore.ps1
```

Notas:

- `scripts/generate-ota-keys.js` se niega a sobrescribir la llave privada existente; `--force` rota la llave (requiere recompilar y distribuir un APK nuevo antes de firmar OTA con la nueva).
- `scripts/setup-release-keystore.ps1` no sobrescribe un keystore existente. Si falta `android/keystore.properties`, restaura las credenciales desde tu respaldo.
- En CI se pueden inyectar `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` y `OTA_PRIVATE_KEY_PATH` como secretos, sin archivos locales.

## 2. Versionado

Editar `android/version.properties` antes de cada release:

```properties
VERSION_CODE=2
VERSION_NAME=1.1.0
```

`VERSION_CODE` debe incrementarse siempre (Android rechaza instalar un APK con código menor o igual). `package-ota.js` lee este mismo archivo para publicar `apkVersion`/`apkVersionCode` en `version.json`, de modo que la app detecta la reinstalación de APK cuando el código remoto supera al instalado.

## 3. Compilar y publicar el APK release

```powershell
npm run deploy:apk
```

El script (`scripts/deploy-apk.ps1`):

1. Compila Angular (`npm run build`), sincroniza Capacitor en modo producción (`CAPACITOR_DEV` vacío) y ejecuta `gradlew.bat assembleRelease`.
2. Verifica con `apksigner verify --verbose --print-certs` que la firma v2/v3 sea válida.
3. Verifica con `aapt` que el APK no sea debuggable y que el manifiesto tenga `allowBackup=false` y `usesCleartextTraffic=false`.
4. Resuelve bucket, distribución y dominio con `terraform output` sobre el state remoto (sin IDs hardcodeados; exportar `AWS_PROFILE` o pasar `-Profile`).
5. Sube `downloads/tienda-donapaty.apk` y una copia versionada `downloads/releases/tienda-donapaty-<versionName>-<versionCode>.apk`, guarda copia local en `backups/releases/` e invalida `/downloads/*`.

> Fase 6/7 (corregido): el APK release usa `API_BASE_URL` hacia CloudFront `/api` y un origen local propio `https://app.donapaty.local` (`server.hostname = app.donapaty.local`, `androidScheme: https`). **No usar el dominio CloudFront como `server.hostname`**: Capacitor intercepta ese host para servir assets locales y rompe `/api` e imágenes remotas. `native_app_hostname` está en la allowlist CORS de API Gateway/Lambda y S3; no se requiere `CapacitorHttp`. Ver `docs/adr/0009-apk-origen-nativo-cors-sqlite.md`.

Para validar un APK ya compilado sin subirlo a AWS:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/deploy-apk.ps1 -SkipBuild -VerifyOnly
```

## 3b. Notificaciones y permisos (v1.1.2+)

- El permiso de notificaciones (`POST_NOTIFICATIONS` en Android 13+) solo se solicita cuando el usuario pulsa **Activar/Reactivar notificaciones** en Perfil (`PushNotificationService.inicializar(true)`). El arranque pasivo comprueba el estado y no abre diálogos.
- `@capacitor/local-notifications` pide el permiso implícitamente si se llama `schedule()` sin concederlo. Por eso `LiveUpdateService` solo programa las notificaciones locales de progreso/actualización si `checkPermissions().display === 'granted'`; no debe llamarse `schedule()` sin esa comprobación.
- No publicar un APK nuevo sin publicar antes/enseguida el frontend/OTA correspondiente: un APK con bundle embebido nuevo puede descargar el OTA anterior si el manifiesto aún lo apunta. Tras publicar ambos, verificar `/updates/version.json`, `/downloads/tienda-donapaty.apk` y la copia versionada.

## 4. Compilar y publicar frontend + OTA firmado

```powershell
npm run deploy:frontend
```

El script requiere la llave privada OTA, compila Angular, ejecuta `scripts/package-ota.js` (genera `www/updates/bundle-<version>.zip`, `sha256` y `www/updates/version.json` firmado con RSA-PSS-SHA256), valida el manifiesto, sincroniza `www/` a S3 con `--delete` conservando `downloads/*` (los bundles OTA anteriores se eliminan de S3) e invalida CloudFront (`/*`).

Variables opcionales para `package-ota.js`:

- `CLOUDFRONT_URL`: por defecto `https://d1a6rub2w65qdc.cloudfront.net`; `deploy-frontend.ps1` lo toma de Terraform.
- `OTA_PRIVATE_KEY_PATH`: ruta alternativa a la llave privada.
- `OTA_MANDATORY=true`: marca la actualización como crítica (se avisa al usuario; se aplica al cerrar y reabrir la app).
- `REQUIERE_REINSTALACION=true` / `MOTIVO_REINSTALACION`: fuerza el aviso de reinstalación de APK.

## 5. Corte debug → release (obligatorio para dispositivos actuales)

La firma release es distinta de la debug: Android **no** permite actualizar encima. Antes del corte:

0. Publicar el release con `npm run deploy:apk` (reemplaza `/downloads/tienda-donapaty.apk` y elimina el APK debug público) y publicar frontend + OTA firmado con `npm run deploy:frontend` (el APK release solo acepta manifiestos firmados; el manifiesto antiguo sin firma será rechazado).
1. Avisar al personal la ventana de corte.
2. En cada dispositivo con la app debug: abrir la app con internet y esperar a que la cola de sincronización quede en **0 pendientes** (ventas, caja y pedidos offline sincronizados).
3. Verificar en el panel/administración que no queden ventas pendientes de ese dispositivo.
4. Desinstalar la app debug en el dispositivo (se borran datos locales, incluida la BD SQLCipher).
5. Instalar el APK release desde `https://d1a6rub2w65qdc.cloudfront.net/downloads/tienda-donapaty.apk` (o instalar la copia versionada).
6. Iniciar sesión online con la cuenta del empleado, activar/verificar biometría y hacer una venta de prueba.
7. Confirmar que `https://d1a6rub2w65qdc.cloudfront.net/downloads/tienda-donapaty.apk` ya sirve el release (no debug) y que el código de versión es el nuevo.

Nota: `android:allowBackup="false"` evita que Android respalde/restaure datos de la app; no hay migración automática de datos entre debug y release. El corte requiere el paso 2 de sincronización total.

## 6. Flujo OTA esperado en dispositivo

1. Al abrir la app (y periódicamente en primer plano), `LiveUpdateService` consulta `/updates/version.json` con `no-cache`.
2. Verifica la firma RSA-PSS-SHA256 con la clave pública embebida y valida que las URLs pertenezcan al CloudFront configurado; si la firma o URL son inválidas, ignora el manifiesto y avisa en logs.
3. Si hay versión nueva (y el `apkVersionCode` remoto no supera al instalado), descarga el ZIP con `checksum: sha256`. Capgo compara el SHA-256 del ZIP descargado contra el checksum (con `publicKey` configurado, un checksum ausente o distinto rechaza el bundle).
4. Tras verificar también el checksum devuelto, guarda el bundle como pendiente y muestra el aviso "se aplicará al cerrar y volver a abrir la app". **No recarga en caliente** aunque haya venta o caja abiertas.
5. En el siguiente arranque en frío, `init()` comprueba que el bundle pendiente siga en estado `pending` con el checksum correcto y lo activa con `CapacitorUpdater.set()`. Si el nuevo bundle no logra arrancar, Capgo revierte al bundle anterior.

## 7. Checklist de validación en dispositivo real (pendiente cuando haya equipo)

- [ ] Instalar el release desde cero e iniciar sesión online; verificar biometría y sesión offline.
- [ ] Confirmar SQLCipher operativo (la BD no es legible sin la app) y que el respaldo Android no expone datos (`adb backup` no disponible / `allowBackup=false`).
- [ ] Probar que HTTP en claro queda bloqueado en release.
- [ ] Hacer una venta y abrir caja; publicar un OTA de prueba; confirmar que la app descarga y avisa sin recargar ni perder la venta/caja.
- [ ] Cerrar y reabrir la app; confirmar que el bundle OTA se aplica y que la caja/venta pendiente siguen intactas.
- [ ] Manipular `version.json` (o el ZIP) en un entorno de prueba y confirmar que la app rechaza la actualización (firma/checksum inválidos).
- [ ] Verificar notificaciones push, escáner de código de barras, cámara y compartir archivos con R8 activo.
- [ ] Confirmar que no existe ningún APK debug público en `/downloads/`.

## 8. Rotación de llaves

- **Keystore release:** no rotar salvo compromiso. Android solo acepta actualizaciones firmadas con la misma llave; perderla o rotarla obliga a publicar una app con nuevo `applicationId` o reinstalación completa coordinada.
- **Llave OTA:** si se compromete, generar un par nuevo (`node scripts/generate-ota-keys.js --force`), actualizar el fixture de `src/app/services/ota-signature.spec.ts` con una firma nueva, publicar un APK release con la nueva clave pública embebida y solo entonces empezar a firmar manifiestos OTA con la llave nueva. Los APK viejos rechazarán los manifiestos nuevos.
