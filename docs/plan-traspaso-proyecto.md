# Plan de traspaso del proyecto — Tienda Doña Paty

> **Estado:** Plan operativo listo para ejecutar (no ejecutado).
> **Fecha base:** 2026-12-20.
> **Alcance:** entregar el proyecto completo —código, cuentas, infraestructura, datos, app Android, pipeline, respaldos, credenciales y secretos— de forma verificable y segura.
> **Advertencia de seguridad:** este documento **no contiene contraseñas, llaves ni valores de secretos**. Solo inventaría qué existe, dónde vive y cómo se transfiere. Los valores reales deben viajar por gestor de contraseñas o archivo cifrado, nunca por git, chat, correo o tickets.

## 0. Estado de referencia al iniciar el traspaso

| Elemento                     | Valor de referencia (2026-12-20)                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| Repositorio                  | `https://github.com/SandyGanchez/Tienda` (ramas `develop` y `main`; main `da592c4`)                |
| Cuenta AWS origen            | `293626296338` · región `us-east-1` · perfil local `terra-profile` (usuario `terra-iam`)           |
| Backend producción           | Lambda `tienda-donapaty-api-production` · versión `1.0.0+488dd67` · `/api/health` OK               |
| Frontend / dominio           | CloudFront `E3DK9EEDC1FC49` · `https://d1a6rub2w65qdc.cloudfront.net`                              |
| OTA vigente                  | `20261220.022952` (APK objetivo `1.1.3`, build `5`)                                                |
| APK release                  | v1.1.3 build 5 · `/downloads/tienda-donapaty.apk` y copia versionada                               |
| Datos en producción          | DynamoDB ~419 ítems · uploads S3 354 objetos / 646,225,548 bytes                                   |
| Último respaldo completo     | `20261220-032449` (DynamoDB on-demand + export portable + uploads + config/llaves)                 |
| Documento de stack           | [`docs/stack-proyecto.md`](stack-proyecto.md)                                                      |
| Migración a nueva cuenta AWS | [`docs/runbook-migracion-cuenta-aws.md`](runbook-migracion-cuenta-aws.md) (opción B, no ejecutada) |

> Antes de transferir, generar un **respaldo fresco** con `scripts/backup-all.ps1` y anotar su timestamp en este documento; el `20261220-032449` es solo la línea base.

---

## 1. Objetivo y criterios de aceptación

Al cerrar el traspaso, el receptor debe poder:

- [ ] Clonar el repositorio y ejecutar `npm run verify`, Karma y Playwright sin pedir nada al emisor.
- [ ] Acceder como administrador a GitHub, AWS, Google Cloud/Firebase y al gestor de contraseñas con sus propias credenciales y MFA.
- [ ] Consultar el estado de producción (`/api/health`, CloudFront, Lambda, DynamoDB, logs, backups).
- [ ] Desplegar frontend/OTA, APK y backend con los scripts/Terraform del repo (en un entorno controlado o producción según autorización).
- [ ] Restaurar un backup de DynamoDB/uploads en una tabla/bucket temporal y verificar conteos.
- [ ] Firmar un APK/OTA con la keystore y llave OTA actuales (misma firma/`applicationId`).
- [ ] Gestionar incidentes y respaldos con la documentación del repo.
- [ ] Confirmar que el emisor ya no conserva accesos activos al finalizar (o que los conserva solo por acuerdo escrito y temporal).

---

## 2. Modelo de traspaso (decidir antes de tocar accesos)

### Opción A — Transferir titularidad de las cuentas actuales (recomendada si se entrega la operación completa)

Se transfieren las cuentas existentes (AWS `293626296338`, GitHub, Google Cloud/Firebase) al receptor. El dominio CloudFront y los datos siguen igual; no hace falta APK nuevo ni re-login masivo por cambio de dominio.

- **Ventajas:** sin migración de datos ni cambio de dominio/APK; menor riesgo operativo; los respaldos y el state de Terraform siguen siendo válidos.
- **Requisitos:** cambiar correo/contraseña/MFA/billing de la cuenta AWS al receptor, transferir repo GitHub y proyectos Google/Firebase, transferir keystore/OTA, rotar credenciales de despliegue.
- **Riesgos:** el emisor podría conservar accesos residuales si no se rotan todas las llaves; cambio de titularidad de AWS implica revisar billing, contactos alternos, métodos de pago, cuentas vinculadas y Organización.

### Opción B — Migrar a cuentas del receptor (cuenta AWS/Firebase nuevas)

Se ejecuta [`docs/runbook-migracion-cuenta-aws.md`](runbook-migracion-cuenta-aws.md): nueva cuenta AWS, nuevo state Terraform, buckets nuevos, restauración de datos, nuevo dominio CloudFront (implica **APK 1.1.4 build 6** con el dominio nuevo), nuevo OTA firmado y nueva configuración de Google/Firebase.

- **Ventajas:** el receptor queda dueño de cuentas nuevas desde cero; el emisor puede cerrar su cuenta AWS tras verificar el backend nuevo (ya está considerado en el runbook).
- **Requisitos:** ventana de corte, respaldo final congelado, purga de destinos antes del restore final, distribución manual del APK a los ~4 dispositivos del dueño, actualización de secretos CI y validación completa.
- **Riesgos:** cambio de dominio (web distinto origen → re-login web y permisos push nuevos); dominios CloudFront no portables; tiempo de ventana.

> Registrar la opción elegida y fecha en la sección 10 (acta de traspaso).

---

## 3. Inventario de activos, credenciales y secretos

Cada fila debe quedar verificada en la reunión de traspaso. "Custodio actual" es el dueño saliente; "custodio final" el receptor designado.

| #   | Activo / Secreto                                                                                                        | Dónde vive                                                    | Cómo se transfiere                                                                                                            | Acción de seguridad / verificación                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Cuenta AWS `293626296338`** (root: correo, contraseña, MFA, teléfono)                                                 | Consola AWS / gestor del dueño                                | Opción A: transferir titularidad y cambiar correo root, contraseña, MFA y contacto. Opción B: crear cuenta nueva del receptor | MFA nuevo del receptor; retirar MFA viejo; actualizar contactos alternos y billing; revisar Organización/SSO si existe                                                           |
| 2   | **Facturación AWS** (método de pago, plan de soporte, impuestos, alertas)                                               | AWS Billing                                                   | Transferir/actualizar al receptor                                                                                             | Confirmar que no queden cargos al emisor; activar Budget/alarmas si se decide `ops_profile=basic`                                                                                |
| 3   | **Usuario IAM `terra-iam` y perfil local `terra-profile`** (access keys)                                                | AWS IAM + `~/.aws/credentials` local                          | **No transferir** las access keys. Crear usuario/rol/access keys propias del receptor; desactivar las viejas al cerrar        | Rotar access keys; aplicar mínimo privilegio tras migración; nunca enviar `~/.aws` por chat                                                                                      |
| 4   | **State remoto Terraform** (`s3://tienda-donapaty-tfstate-293626296338/tienda-donapaty/terraform.tfstate`)              | Bucket S3 privado + tabla lock `tienda-donapaty-tfstate-lock` | Opción A: incluido en cuenta transferida. Opción B: crear state/bucket nuevos con `bootstrap-terraform-state.js`              | El receptor debe ejecutar `terraform init` con su perfil y `terraform plan` sin cambios; no editar state a mano                                                                  |
| 5   | **Repositorio GitHub** `SandyGanchez/Tienda` (admin, PRs, protección de ramas, Actions, Dependabot)                     | GitHub                                                        | Transferir propiedad del repo o agregar admin con transferencia posterior; MFA nueva                                          | Configurar 2FA obligatorio; revisar colaboradores, deploy keys, webhooks, PATs y SSH keys viejas                                                                                 |
| 6   | **GitHub Actions secrets/variables** (nombres en §3.1)                                                                  | GitHub repo settings                                          | Crear/actualizar secretos cifrados en el repo transferido con valores del gestor                                              | Rotar credenciales AWS/secretos TF al entregar                                                                                                                                   |
| 7   | **Repo Git local / commit base**                                                                                        | Máquina del dueño + GitHub                                    | Tag de entrega recomendado: `traspaso-AAAAMMDD`; el receptor clona desde GitHub                                               | No entregar carpetas `node_modules`, `.angular`, `dist`, `www`, `.terraform` (reproducibles)                                                                                     |
| 8   | **`backend/.env`** (variables locales)                                                                                  | Archivo local ignorado + respaldo `config/<TS>/backend/.env`  | Gestor de contraseñas / sobre cifrado                                                                                         | El receptor ajusta valores locales; no reutilizar credenciales personales                                                                                                        |
| 9   | **`terraform/terraform.tfvars`** (incluye `jwt_secret`, `hashids_salt`, Google client ID/secret y variables de entorno) | Archivo local ignorado + `config/<TS>/`                       | Gestor de contraseñas / sobre cifrado                                                                                         | Opción A: reutilizar y rotar después; Opción B: crear tfvars nuevos con buckets/dominio nuevos                                                                                   |
| 10  | **`JWT_SECRET` y `HASHIDS_SALT`**                                                                                       | Terraform → Lambda env + tfvars                               | Gestor de contraseñas; rotación coordinada                                                                                    | Rotar `JWT_SECRET` invalida sesiones (avisar re-login); rotar `HASHIDS_SALT` cambia IDs públicos; reutilizar en Android conserva sesión con mismo `app.donapaty.local`           |
| 11  | **OAuth Google** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, cliente web `1021600656444-...`)                          | Google Cloud Console + tfvars + Lambda                        | Opción A: transferir proyecto GCP/Firebase; Opción B: recrear/ajustar OAuth en proyecto del receptor                          | Revisar Authorized JS origins/redirects, SHA-1 Android si aplica, pantalla de consentimiento y client secret; rotar secret si se crea cliente nuevo; actualizar Lambda/Terraform |
| 12  | **Proyecto Firebase `donapaty`** (Auth, FCM, configuración web/Android)                                                 | Firebase Console / Google Cloud IAM                           | Transferir proyecto o agregar Owner al receptor en GCP/Firebase                                                               | Verificar Authentication, Authorized domains, Cloud Messaging, usuarios/permisos; mantener VAPID/web config                                                                      |
| 13  | **`android/app/google-services.json`**                                                                                  | Archivo local ignorado + `config/<TS>/`                       | Gestor/sobre cifrado                                                                                                          | Debe corresponder al proyecto Firebase y `applicationId com.donapaty.tienda`                                                                                                     |
| 14  | **`backend/src/config/fcm-credentials.json`** (service account FCM)                                                     | Archivo local ignorado + `config/<TS>/`                       | Gestor/sobre cifrado                                                                                                          | Terraform lo inyecta en `FCM_CREDENTIALS_JSON`; si se rota, regenerar en Firebase Console, actualizar archivo y `terraform apply`; borrar llave vieja                            |
| 15  | **Keystore release Android** `android/keystore/tienda-release.p12`                                                      | Local + `backups/keys/tienda-release.p12` + `config/<TS>/`    | Contraseña aparte por gestor; archivo por sobre cifrado                                                                       | **Crítico e irremplazable**: sin esta llave no hay actualizaciones instalables sobre la app. Verificar SHA-256 y fingerprint (`apksigner verify --print-certs`)                  |
| 16  | **`android/keystore.properties`** (store/key password y alias)                                                          | Local + `config/<TS>/`                                        | Gestor de contraseñas                                                                                                         | Mantener junto al keystore; no rotar sin coordinar recompilación de APK                                                                                                          |
| 17  | **`backups/keys/keystore-credentials.txt`**                                                                             | Local + `config/<TS>/`                                        | Gestor de contraseñas                                                                                                         | Misma custodia que #15/#16                                                                                                                                                       |
| 18  | **Llave privada OTA** `backups/keys/ota-private.pem`                                                                    | Local + `config/<TS>/`                                        | Sobre cifrado + gestor                                                                                                        | Debe corresponder a `src/environments/ota-public-key.ts`; si se rota se requiere APK nuevo con pública nueva. Respaldo en 2 lugares                                              |
| 19  | **Clave pública OTA** `src/environments/ota-public-key.ts`                                                              | Repo (público)                                                | Incluida en el repo                                                                                                           | Verificar pareja con #18                                                                                                                                                         |
| 20  | **Bucket backups** `tienda-donapaty-backups-293626296338` (DynamoDB exports, uploads, config, manifests)                | Cuenta AWS origen                                             | Opción A: cuenta transferida; Opción B: copiar/archivar al bucket/almacenamiento del receptor antes de borrar cuenta vieja    | Verificar conteos/bytes/SHA; ojo con lifecycle (90/180/365 días); conservar llaves también fuera de AWS                                                                          |
| 21  | **Bucket uploads** `tienda-donapaty-uploads` + **bucket frontend** `tienda-donapaty-frontend`                           | Cuenta AWS origen                                             | Opción A: transferidos; Opción B: datos restaurados/copiados                                                                  | Frontend es reproducible (no requiere backup); uploads sí están respaldados                                                                                                      |
| 22  | **Tabla DynamoDB** `tienda-donapaty-table-production` (y lock)                                                          | Cuenta AWS origen                                             | Opción A: transferida; Opción B: restaurada desde export portable                                                             | Verificar ítems por prefijo y muestras; PITR/deletion protection activos                                                                                                         |
| 23  | **Dominio CloudFront** `d1a6rub2w65qdc.cloudfront.net` (ID `E3DK9EEDC1FC49`)                                            | Cuenta AWS origen                                             | No es transferible entre cuentas. Opción A: permanece. Opción B: cambia a nuevo dominio y requiere APK nuevo                  | Si en el futuro se adquiere dominio propio, configurar Route53/ACM; hoy no hay dominio propio                                                                                    |
| 24  | **APKs publicados / releases locales** (`backups/releases/`)                                                            | S3 frontend + copia local                                     | Opcional como cortesía; el receptor puede recompilar                                                                          | No contienen secretos; última copia v1.1.3 build 5                                                                                                                               |
| 25  | **Respaldos/evidencias locales** `backups/evidence/*`, `backups/tfstate/*`                                              | Máquina del dueño                                             | Entregar manifiestos (sin secretos) si se requiere trazabilidad; el state local viejo no se migra                             | No entregar JSON de datos PII; los backups viven cifrados en S3                                                                                                                  |
| 26  | **Credenciales personales de herramientas** (`gh auth`, tokens GitHub, sesión navegador, AWS SSO)                       | Máquina del dueño                                             | **No transferir**. El receptor autentica con su propia cuenta                                                                 | Revocar PATs, llaves SSH, sesiones y access keys viejas al cierre                                                                                                                |
| 27  | **Cuenta(s) de correo/contacto de soporte**                                                                             | Dueño                                                         | Definir correo de contacto técnico del receptor                                                                               | Actualizar contactos de AWS/Google/Firebase/GitHub                                                                                                                               |

### 3.1 GitHub Actions secrets/variables (nombres)

Configurados en `https://github.com/SandyGanchez/Tienda/settings/secrets/actions` (y variables en `.../settings/variables/actions`):

- `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
- `TF_VAR_JWT_SECRET`, `TF_VAR_GOOGLE_CLIENT_ID`, `TF_VAR_GOOGLE_CLIENT_SECRET`, `TF_VAR_HASHIDS_SALT`
- `TF_VAR_FRONTEND_DOMAIN_NAME`, `TF_VAR_BUCKET_NAME`, `TF_VAR_UPLOADS_BUCKET_NAME`, `TF_VAR_OPS_PROFILE`, `TF_VAR_ALERT_EMAIL`

Los últimos cinco tienen fallback a los valores actuales en `.github/workflows/ci.yml`; si el receptor usa cuenta/dominio nuevos (Opción B), debe definir todos los secretos nuevos (ver runbook de migración §8.1).

### 3.2 Llaves/secretos locales que el receptor debe custodiar

- `backups/keys/ota-private.pem`
- `backups/keys/tienda-release.p12`
- `backups/keys/keystore-credentials.txt`
- `android/keystore/tienda-release.p12`
- `android/keystore.properties`
- `android/app/google-services.json`
- `backend/src/config/fcm-credentials.json`
- `backend/.env`
- `terraform/terraform.tfvars`
- Copia de seguridad de todos los anteriores en **gestor de contraseñas** del receptor + copia offline cifrada (la llave OTA y el keystore son irremplazables).

---

## 4. Paquete de traspaso (entrega documental y secreta)

### 4.1 Entrega por dos canales separados

1. **Canal A — Código y documentación:** repositorio GitHub + este repo (docs, scripts, runbooks). Crear tag de entrega, por ejemplo `traspaso-20261220`, sobre el commit acordado. No incluir secretos en git.
2. **Canal B — Secretos:** gestor de contraseñas compartido (recomendado) o archivo cifrado (p. ej. 7-Zip AES-256 / `age`) con contraseña entregada por otro canal (verbal/presencial). Nunca por chat/correo.

### 4.2 Contenido mínimo del gestor de contraseñas / sobre cifrado

Organizar como entradas independientes (no todo en un solo archivo):

- AWS: acceso root/consola, método de pago/contactos (si Opción A), access keys del nuevo deploy (si Opción B), perfil/datos de facturación.
- GitHub: repositorio/transferencia, secretos de Actions (o referencia a generarlos), 2FA/recovery codes del receptor.
- Google Cloud/Firebase: acceso Owner, OAuth client secret, service account FCM, configuración de dominios autorizados.
- Firma APK: keystore `.p12`, `keystore.properties`, `keystore-credentials.txt`, fingerprint SHA-256.
- Firma OTA: `ota-private.pem` y confirmación de pareja con `ota-public-key.ts`.
- Terraform: `terraform.tfvars` (contiene `jwt_secret`, `hashids_salt`, Google client ID/secret), `terraform.tfstate.backup` local (solo referencia histórica; el state real es el remoto).
- Backend: `backend/.env`, `fcm-credentials.json`.
- Android: `google-services.json`.
- Backups: ubicación `s3://tienda-donapaty-backups-293626296338/...`, manifiestos y proceso de restauración.

### 4.3 Verificación del paquete cifrado

- Calcular `sha256` del archivo cifrado y compartirlo por canal separado.
- El receptor descifra en máquina limpia, verifica hashes de manifiestos `config-<TS>.json` contra lo entregado y confirma que los archivos críticos existen (no vacíos).
- Borrar copias temporales del sobre/archivos descargados que no correspondan al gestor de contraseñas.

---

## 5. Fases y cronograma sugerido

Duración orientativa (ajustar según modelo):

- **Opción A (transferir cuentas):** 0.5–1 día de trabajo + rotación/verificación.
- **Opción B (migrar a cuentas nuevas):** 1–2 días (incluye migración AWS/APK ya detallada en su runbook).

### Fase 0 — Preparación y acuerdos (T-7 a T-1)

- [ ] Firmar acuerdo/NDA y definir receptor(es) con acceso admin y MFA propio.
- [ ] Elegir **Opción A o B** y registrarla en la sección 10.
- [ ] Congelar alcance: tag de entrega en el commit validado; no mezclar features nuevos durante la ventana.
- [ ] Ejecutar `scripts/backup-all.ps1` fresco y verificar manifiestos `dynamodb-<TS>.json`, `uploads-<TS>.json`, `config-<TS>.json` (llaves críticas `uploaded:true`).
- [ ] Hacer un **restore drill** del export a una tabla temporal (`restore-dynamodb-export.js --table ... --create-table --verify-samples 20`) y borrarla al terminar; verificar muestras de uploads.
- [ ] Revisar que GitHub Actions, AWS, Google Cloud y Firebase tengan recoveryCodes/MFA actualizados y accesibles al dueño actual para no quedar bloqueados durante la transferencia.
- [ ] Preparar gestor de contraseñas compartido/sobre cifrado y lista de verificación de la sección 3.
- [ ] Si Opción A: preparar cambio de correo root/MFA/billing; si Opción B: preparar cuenta AWS nueva y perfil IAM `tienda-new` (ver runbook de migración).

### Fase 1 — Código y CI/CD (GitHub)

- [ ] El receptor clona el repo y ejecuta:
  ```powershell
  npm ci
  npm --prefix backend ci
  npm run verify
  npm run test:frontend:ci
  npm run build; npm run e2e
  ```
- [ ] Transferir el repositorio al receptor (Settings → General → Danger Zone → Transfer) o agregar admin y transferir después; verificar que ramas `develop`/`main` y protección sigan activas.
- [ ] Confirmar Actions habilitado, Dependabot y gitleaks; revisar workflows/PRs abiertos.
- [ ] Configurar secretos de Actions con credenciales propias del receptor (Opción A: rotar AWS keys; Opción B: secretos nuevos + `TF_VAR_*` nuevos).
- [ ] Retirar colaboradores, deploy keys, PATs y webhooks que ya no correspondan.
- [ ] Verificar que el repo no contenga secretos (`gitleaks` en CI) y que `.gitignore` siga cubriendo `.env`, tfvars, keystore, backups, `www`, etc.

### Fase 2 — AWS

#### Opción A — Transferir cuenta `293626296338`

- [ ] Cambiar correo root al del receptor, actualizar contraseña y registrar MFA nuevo (retirar el MFA anterior).
- [ ] Actualizar contactos alternos (billing/operaciones/seguridad), método de pago, datos fiscales y plan de soporte.
- [ ] Crear usuarios/roles nuevos para el receptor (admin break-glass + deploy con permisos equivalentes o mínimo privilegio); no reutilizar `terra-iam`.
- [ ] Configurar perfil local nuevo del receptor (`aws configure --profile tienda-...`), verificar `aws sts get-caller-identity` → cuenta `293626296338`.
- [ ] Validar en modo lectura:
  - `terraform -chdir=terraform init -reconfigure -input=false`
  - `terraform -chdir=terraform plan -input=false -no-color` → **No changes** (o solo drift esperado y revisado).
  - `curl` health/frontend/manifiesto OTA/APK.
  - Listar buckets (`aws s3 ls`), tabla DynamoDB y logs CloudWatch; verificar acceso a backups.
- [ ] Desactivar/eliminar access keys de `terra-iam` cuando el receptor confirme que opera con sus credenciales.
- [ ] Revisar IAM: políticas mínimas, usuarios inactivos, MFA de usuarios, rotación de llaves; revisar CloudTrail (si existe) o habilitar trail si se requiere auditoría.

#### Opción B — Migrar a cuenta nueva

- [ ] Seguir completo `docs/runbook-migracion-cuenta-aws.md` (fases 0 a 6): state nuevo, tfvars nuevos, apply, restore, APK 1.1.4, purga/restore final, smoke, bloquear API vieja, archivar backups, eliminar cuenta anterior solo tras verificación.
- [ ] Al finalizar, validar `terraform plan` sin cambios en cuenta nueva y `aws sts get-caller-identity` con el perfil del receptor.

### Fase 3 — Google Cloud y Firebase

- [ ] Agregar al receptor como **Owner** en Google Cloud IAM y en el proyecto Firebase `donapaty` (o transferir proyecto si la organización lo permite).
- [ ] Verificar acceso a:
  - Credenciales OAuth (cliente web) y pantalla de consentimiento.
  - Authorized JavaScript origins y Authorized domains de Firebase Auth.
  - Vínculo Android: package `com.donapaty.tienda` + SHA-1 del keystore release (si se recrea el proyecto).
  - Cloud Messaging (FCM) y service account.
- [ ] Opcional recomendado: crear un nuevo service account key para FCM del receptor, guardar como `backend/src/config/fcm-credentials.json`, ejecutar `terraform apply` (actualiza `FCM_CREDENTIALS_JSON` del Lambda), validar push y **borrar la llave anterior** en Google Cloud.
- [ ] Probar login web con Google y login nativo en Android; probar notificaciones push (token nuevo o existente).
- [ ] Si Opción B: agregar el nuevo dominio CloudFront a OAuth JS origins y Firebase Auth authorized domains; confirmar `google-services.json` del proyecto sigue sirviendo a Android (mismo proyecto Firebase).

### Fase 4 — Llaves de firma APK y OTA

- [ ] Transferir `tienda-release.p12`, `keystore.properties` y `keystore-credentials.txt` por canal seguro; el receptor guarda en gestor de contraseñas y verifica:
  - SHA-256 del `.p12` coincide con el manifiesto de respaldo.
  - `keytool -list -v -keystore ...` muestra alias `tienda-release` y vigencia.
  - `apksigner verify --print-certs <APK v1.1.3 build 5>` coincide con el certificado del keystore (misma firma permite instalar actualizaciones).
- [ ] Transferir `ota-private.pem`; verificar que corresponde a la clave pública en `src/environments/ota-public-key.ts` (el receptor puede firmar un manifiesto de prueba en local con `scripts/package-ota.js` y verificar la firma; no publicar en producción sin autorización).
- [ ] Confirmar que ambos respaldos existen en al menos dos lugares (gestor de contraseñas + copia cifrada offline) y que el emisor elimina sus copias locales si así se acuerda, o las conserva como custodia de emergencia documentada.
- [ ] **No rotar** keystore ni llave OTA durante el traspaso salvo sospecha de compromiso; rotarlas exige distribuir un APK nuevo con la llave pública nueva y coordinar dispositivos.

### Fase 5 — Datos, backups y almacenamiento

- [ ] Confirmar respaldo fresco reciente (`20261220-032449` o el generado en Fase 0) y accesos al bucket de backups.
- [ ] Para Opción A: el receptor verifica acceso al bucket de backups, state bucket, tabla DynamoDB, buckets frontend/uploads y CloudFront desde su cuenta/perfil.
- [ ] Para Opción B: ejecutar restauración final y validar conteos/muestras; archivar en cuenta nueva los respaldos históricos necesarios antes de borrar la cuenta anterior; verificar que las URLs de producción nuevas respondan.
- [ ] Verificar lifecycle de backups (uploads 180 días, exports/config 90 días, manifiestos 365 días): si el receptor necesita retención distinta, ajustar política/bucket de archivo y documentarlo.
- [ ] Verificar que la keystore/OTA/secretos también están en el gestor de contraseñas del receptor, no solo en S3 (S3 expira `config/` a 90 días).

### Fase 6 — Validación de aceptación del receptor

El receptor firma la aceptación tras ejecutar:

- [ ] `npm run verify`, `npm run test:frontend:ci`, Playwright (15 tests) e integración DynamoDB Local (opcional/con Docker) en su máquina.
- [ ] `aws sts get-caller-identity` con su perfil; `terraform plan` sin cambios; `aws s3 ls` de buckets y tabla DynamoDB.
- [ ] Producción: `/api/health` (versión esperada), `/`, `/login`, `/updates/version.json`, descarga APK, una imagen `/uploads/productos/...`.
- [ ] Prueba funcional controlada con usuario de prueba/autorización: login admin, catálogo, `/clientes`, caja/corte si aplica; evitar dejar datos persistes de prueba sin limpiar.
- [ ] Restore drill de DynamoDB a tabla temporal y verificación de uploads (muestra SHA-256) usando los scripts del repo.
- [ ] APK: instalar sobre build anterior (sin desinstalar) o en dispositivo/emulador de prueba; verificar login, catálogo, OTA y push.
- [ ] Revisar que el emisor ya no tenga accesos activos no acordados (ver Fase 7).
- [ ] Registrar aceptación en la sección 10.

### Fase 7 — Corte de accesos, revocación y rotación

Orden recomendado una vez validado el receptor (Opción A):

1. [ ] Transferir/actualizar titularidad de GitHub, AWS, Google Cloud/Firebase y facturación; aceptar invitaciones de admin con cuentas del receptor.
2. [ ] Retirar al emisor de GitHub (o dejar acceso de solo lectura temporal si se acordó soporte); revocar PATs, SSH keys y sesiones.
3. [ ] En AWS: desactivar/eliminar access keys de `terra-iam` y usuarios viejos; conservar solo accesos del receptor; revisar roles/políticas y MFA.
4. [ ] En Google Cloud/Firebase: retirar permisos del emisor si no se acordó soporte; borrar llaves de service account viejas si se generaron nuevas.
5. [ ] Rotar secretos si el emisor no debe conservar acceso:
   - `JWT_SECRET`: invalida sesiones (avisar re-login general).
   - `HASHIDS_SALT`: cambia IDs públicos codificados; revisar enlaces/documentos que usen IDs.
   - `GOOGLE_CLIENT_SECRET`: crear/actualizar secreto en Google Cloud y `terraform.tfvars` + `terraform apply` (coordinar; no romper login).
   - Service account FCM (ver Fase 3).
   - Access keys AWS del receptor (las del emisor ya eliminadas).
   - **No rotar** keystore/OTA salvo compromiso; si se rota OTA, publicar APK nuevo con pública nueva; si se rota keystore, se pierde la actualización directa sobre la app instalada.
6. [ ] Borrar copias locales de secretos del emisor que ya no custodie (según acuerdo), conservando evidencia de entrega y respaldos de emergencia acordados.

### Fase 8 — Cierre y soporte

- [ ] Periodo de acompañamiento acordado (p. ej. 5–10 días hábiles) con canal de contacto definido.
- [ ] Transferir conocimiento de pendientes: `ops_profile=free` (SNS/alarmas/Budget), dominio propio/TLS 1.2+, migración AWS no ejecutada (si Opción A), pruebas en dispositivo físico real.
- [ ] Actualizar documentación con nuevos custodios/correos/URLs si cambiaron.
- [ ] Archivar acta de traspaso y checklist firmada.

---

## 6. Matriz de riesgos y controles

| Riesgo                                                     | Impacto                                               | Control                                                                                                              |
| ---------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Pérdida del keystore release o llave OTA                   | No se pueden publicar actualizaciones instalables/OTA | Transferir por gestor + copia offline cifrada; verificar firmas antes de cerrar; no rotar sin coordinar              |
| Secretos filtrados en git/chat/correo                      | Compromiso total de cuentas/datos                     | Usar gestor de contraseñas/sobre cifrado; gitleaks en CI; revisar historial antes de transferir; rotar si hay duda   |
| Cuenta AWS/Firebase bloqueada por MFA o billing del emisor | Pérdida de control de producción                      | Transferir titularidad/MFA/billing antes de revocar al emisor; verificar recovery codes; mantener ventana de soporte |
| Respaldos expiran o se borran antes de copiar              | Pérdida de histórico/datos                            | Copiar/archivar antes de cerrar cuenta; recordar lifecycle 90/180/365 días; respaldo fuera de AWS de llaves          |
| Migración Opción B con datos obsoletos                     | Datos faltantes/duplicados                            | Congelar, backup final, purgar destinos, restore único y verificación de conteos/muestras                            |
| Cambio de dominio (Opción B) deja APK viejo sin servicio   | App de dispositivos deja de funcionar                 | Publicar APK 1.1.4 build 6 y OTA nuevo; actualizar los ~4 dispositivos; bloquear API vieja tras verificar            |
| Sesiones/IDs rotos por rotar secretos sin avisar           | Re-login masivo, enlaces/IDs inválidos                | Coordinar rotación después de transferir; comunicar; probar login web/Android                                        |
| Fuga de datos PII en backups locales                       | Incumplimiento/seguridad                              | No entregar JSON de datos; usar S3 cifrado; borrar copias locales temporales; evidence sin PII                       |
| Emisor conserva accesos residuales                         | Acceso no autorizado                                  | Checklist Fase 7: IAM, GitHub, GCP/Firebase, PAT/SSH, sesiones, billing, MFA                                         |

---

## 7. Checklist resumida de traspaso

- [ ] Opción A/B decidida y registrada.
- [ ] Respaldo fresco (`backup-all.ps1`) + restore drill verificado.
- [ ] Tag de entrega en GitHub y repo clonado/verificado por el receptor.
- [ ] GitHub transferido/colaboradores y secrets actualizados; 2FA del receptor activo.
- [ ] AWS: titularidad/MFA/billing/contactos transferidos (A) o cuenta nueva validada (B); perfil nuevo del receptor; `terraform plan` sin cambios.
- [ ] Google Cloud/Firebase: Owner del receptor; OAuth/FCM verificados; llaves rotadas si aplica.
- [ ] Keystore + credenciales + llave OTA transferidos y verificados por firma.
- [ ] Backups históricos/archivo copiados; lifecycle revisado; llaves también en gestor de contraseñas.
- [ ] Validación funcional de producción y APK/OTA por el receptor.
- [ ] Accesos del emisor revocados/rotados; acta firmada y soporte definido.

---

## 8. Contactos y responsables (completar al ejecutar)

| Rol                        | Nombre        | Correo / contacto | Custodia                                    |
| -------------------------- | ------------- | ----------------- | ------------------------------------------- |
| Dueño saliente             | `<pendiente>` | `<pendiente>`     | AWS/GitHub/Google/keystore/OTA/backups      |
| Receptor / nuevo dueño     | `<pendiente>` | `<pendiente>`     | Todas las cuentas y secretos al cierre      |
| Soporte técnico (opcional) | `<pendiente>` | `<pendiente>`     | Solo lectura/soporte temporal según acuerdo |

---

## 9. Acta de traspaso (llenar y firmar al finalizar)

- Fecha/hora de inicio: `__________` · Fecha/hora de cierre: `__________`
- Modelo elegido: `[ ] A — transferencia de cuentas actuales` `[ ] B — migración a cuentas nuevas`
- Commit/tag entregado: `__________`
- Timestamp del respaldo final: `__________`
- URLs verificadas: `[ ] web` `[ ] health` `[ ] manifest OTA` `[ ] APK`
- Credenciales/llaves entregadas por gestor de contraseñas: `[ ] sí` `[ ] no` (detallar):
  `_________________________________________________________________`
- Rotaciones realizadas: `[ ] access keys AWS` `[ ] JWT_SECRET` `[ ] HASHIDS_SALT` `[ ] OAuth secret` `[ ] FCM key` `[ ] otras: ______`
- Accesos del emisor revocados: `[ ] GitHub` `[ ] AWS` `[ ] Google Cloud/Firebase` `[ ] otros: ______`
- Observaciones:
  `_________________________________________________________________`
- Firma dueño saliente: `__________________` · Firma receptor: `__________________`
