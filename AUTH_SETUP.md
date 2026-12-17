# Configuración de autenticación y entorno

Las variables de entorno del backend se validan al arrancar (`backend/src/config/env.ts`) y no tienen valores seguros por defecto. Copia `backend/.env.example` a `backend/.env` (ignorado por git) y define valores locales o de producción.

## Variables obligatorias

- `NODE_ENV`: `development` local o `production` en Lambda.
- `PORT`: puerto HTTP local (por defecto 3000).
- `DEFAULT_SUCURSAL_ID`: entero positivo (por defecto 1 en Terraform; el backend falla si falta).
- `CLIENT_URL`: orígenes exactos separados por coma. En producción solo HTTPS sin localhost/LAN/wildcards.
- `JWT_SECRET` (≥32 caracteres en producción) y `HASHIDS_SALT` (≥16 caracteres): aleatorios, nunca los valores antiguos del repo.
- `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`: OAuth de Google.
- `AWS_REGION`, `AWS_BUCKET_NAME`, `UPLOADS_CDN_URL`, `DYNAMODB_TABLE` (y opcionalmente `DYNAMODB_ENDPOINT` para DynamoDB Local).
- `FCM_CREDENTIALS_JSON` o `backend/src/config/fcm-credentials.json` (ignorado por git) si se usa FCM; por decisión del dueño no se usa SSM por ahora.

## Flujo de sesión

- Empleados: `POST /auth/login` (correo/contraseña con bcrypt) devuelve JWT; en Android la sesión nativa se hidrata desde SecureStorage tras biometría y las credenciales offline viven en SQLite cifrado (SQLCipher).
- Clientes: `POST /auth/google/cliente` con idToken de Google; el cliente solo puede acceder a sus pedidos.
- Los tokens de empleado y cliente están separados por audiencia (`api-audience.ts`); el guard de roles no usa defaults y un empleado sin cargo válido recibe 403.
- En Android, el OAuth nativo requiere `GOOGLE_WEB_CLIENT_ID` en `src/environments/environment*.ts` y el alta del SHA-1 del keystore en Google Cloud (ver `docs/runbook-apk-release.md`).

## Alcance y documentación

La rotación de `JWT_SECRET`/`HASHIDS_SALT` invalida sesiones existentes (avisar re-login general al aplicar Terraform). Para detalles de amenaza y decisiones ver `docs/adr/0002-identidad-offline-y-sesion-segura.md` y `docs/runbook-verificacion-fase7.md`.
