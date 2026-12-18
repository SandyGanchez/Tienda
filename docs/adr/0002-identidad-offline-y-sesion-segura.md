# ADR 0002 — Identidad, sesión offline y almacenamiento seguro (Fase 2)

> Fecha: 2026-12-16
> Estado: aceptado

## Contexto

La auditoría detectó:
- Usuario administrador sembrado en cada instalación (`admin@tienda.com` / `admin1234`) con acceso offline.
- Hash SHA-256 sin salt y comparación directa contra contraseña en texto plano.
- Token falso `offline-token-*` usado como sesión de empleado y contraseña retenida en memoria para "reautenticar".
- SQLite local sin cifrar (`no-encryption`), expuesto a extracción desde el dispositivo.
- Tokens de sesión en `localStorage` en Android y restauración de sesión antes de validar biometría.
- Backend con rol por defecto `ADMINISTRADOR` cuando falta el cargo y JWT de 30 días.
- Interceptor HTTP que podía reutilizar el token de cliente en peticiones de empleado.

## Decisiones

1. **Backend**
   - `resolverRolEmpleado` / `construirEmpleadoSesion`: si no hay cargo válido (`ADMINISTRADOR` o `CAJERO`) se responde `403`; nunca se asume `ADMINISTRADOR`.
   - JWT de empleado: `24h`; JWT de cliente: `7d`. Sin refresh token en esta fase; al expirar se requiere re-login (el modo offline no depende del JWT).
   - Se mantiene la revalidación del empleado/cliente contra DynamoDB en cada petición autenticada.

2. **Credenciales offline (SQLite)**
   - KDF **PBKDF2-HMAC-SHA256**, salt aleatorio de 16 bytes, `210,000` iteraciones, hash de 256 bits (`src/app/services/auth/pbkdf2-credential-verifier.ts`).
   - Se elimina `hashTexto` y cualquier fallback a texto plano; WebCrypto es obligatorio.
   - La contraseña nunca se persiste ni se retiene en memoria/servicios tras el login.
   - `CredentialVerifier` es una interfaz inyectada (`CREDENTIAL_VERIFIER`) para permitir sustitución y pruebas (DIP/OCP).
   - `SqliteAuthRepository` guarda solo `{algoritmo, versión, iteraciones, saltHex, hashHex}`; no acepta roles inválidos ni contraseñas vacías.

3. **Migración de esquema SQLite**
   - Versionado con `PRAGMA user_version`.
   - `v1`: tablas base existentes (productos, ventas, caja, catálogo, `cola_sync`).
   - `v2`: elimina la tabla legacy `usuarios_offline` (invalida hashes SHA-256 y el admin sembrado) y crea la tabla con columnas KDF y `CHECK (cargo IN ('ADMINISTRADOR','CAJERO'))`.
   - Las tablas de ventas, caja, catálogo y `cola_sync` **no se tocan**; las ventas pendientes se conservan.
   - Tras actualizar, cada empleado debe iniciar sesión online una vez en su dispositivo para regenerar su credencial offline.

4. **Cifrado de SQLite (SQLCipher)**
   - `capacitor.config.ts`: `CapacitorSQLite.androidIsEncryption: true`.
   - Passphrase aleatoria de 256 bits generada con `crypto.getRandomValues`, custodiada por el almacén cifrado del plugin SQLite (`EncryptedSharedPreferences` respaldado por Android Keystore). Nunca se guarda en `localStorage` ni en código.
   - Base nueva → `mode: 'secret'`; base plana existente → `mode: 'encryption'` (SQLCipher la migra al abrir); base ya cifrada → `mode: 'secret'`.

5. **Sesión**
   - Unión discriminada: `{ modo: 'online', token, empleado } | { modo: 'offline', empleado, expiraEn }`.
   - `offline-token-*` es rechazado por el codec; sesiones legacy `{ token, empleado }` se migran a `modo: 'online'` si el token es real, o se descartan.
   - La sesión offline expira a las **12 horas** (`OFFLINE_SESSION_TTL_MS`).
   - La sincronización (`SyncService`) solo corre con sesión `online` vigente y JWT real; una sesión offline exige re-login online para sincronizar.
   - `AuthInterceptor` clasifica la audiencia por ruta (`api-audience.ts`): nunca cruza tokens empleado/cliente; solo limpia la sesión de la audiencia que recibió 401.
   - `logout`/`cerrarSesionLocal` limpian memoria y almacenamiento persistente; el login de un tipo de usuario cierra la sesión del otro.

6. **Almacenamiento seguro y biometría**
   - Web: `localStorage` (se mantiene hasta Fase 4/6 con CSP).
   - Android/iOS: `@aparajita/capacitor-secure-storage@8.0.1` (AES-GCM con clave de Android Keystore / Keychain iOS).
   - En nativo las sesiones no se autocargan en memoria; se hidratan explícitamente con `hidratarSesion()`.
   - `StartupComponent` y `LoginPage` ejecutan `biometric.inicializar()` y, si la biometría está habilitada, exigen `biometric.autenticar()` exitoso **antes** de hidratar cualquier token/sesión (`BiometricService.puedeRestaurarSesion`).
   - Sesiones legacy en `localStorage`/`sessionStorage` en Android se mueven al almacén seguro y se borran del almacenamiento plano antes de hidratar.

## Consecuencias

- Instalaciones existentes: requieren conexión a internet y login online una vez por empleado tras actualizar; las ventas/colas pendientes se preservan.
- La base SQLite existente se cifra en el primer arranque de la nueva versión; si el proceso falla, la BD original queda intacta y se reintenta.
- Empleados que solo usaban Google para entrar no obtienen credencial offline hasta que exista un mecanismo de PIN/contraseña local (fuera de alcance de esta fase).
- El cambio de JWT a 24h/7d y la rotación futura de `JWT_SECRET` (Fase 4) invalidan sesiones activas; el modo offline local no se ve afectado hasta expirar sus 12h.
- Pendiente en Fase 3/4: APK release firmado, OTA firmado y cabeceras CSP para el almacenamiento web.
