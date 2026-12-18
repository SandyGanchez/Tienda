# ADR 0004 — Secretos fail-fast, uploads S3 prefirmados y CloudFront OAC

- **Fecha:** 2026-12-16
- **Estado:** Aceptado (Fase 4 del `docs/plan-endurecimiento.md`)
- **Contexto:** el repo contenía defaults de secretos activos (`jwt_secret`, `hashids_salt`, `google_client_secret`), `env.ts` tenía fallbacks silenciosos, el backend escribía uploads en `/tmp` con `multer` y leía comprobantes desde disco, el presign no limitaba tamaño/MIME ni verificaba propiedad del objeto, y el bucket `tienda-donapaty-uploads` era público con CORS abierto y no estaba gestionado por Terraform. Además, el frontend tenía fallback silencioso a endpoints legacy `/imagen` y `/logo`.

## Decisión

### Secretos y configuración

- `terraform/variables.tf` ya no tiene defaults para `jwt_secret`, `hashids_salt`, `google_client_id` ni `google_client_secret`; todas incluyen `validation` y los secretos son `sensitive`. Las validaciones rechazan los valores por defecto antiguos y placeholders `CAMBIAR...`.
- `backend/src/config/env.ts` centraliza la carga con `cargarEnv(process.env)` fail-fast: exige `JWT_SECRET`, `HASHIDS_SALT`, `CLIENT_URL`, `AWS_REGION`, `AWS_BUCKET_NAME`, `UPLOADS_CDN_URL`, `DYNAMODB_TABLE`, `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`; rechaza los secretos por defecto antiguos y exige longitudes mínimas en producción. `dynamo.client.ts` y `formatters.ts` dejaron de tener fallbacks de tabla/salt/JWT.
- **Rotación (responsable: dueño):** los valores nuevos ya están en `terraform/terraform.tfvars` local (no versionado). El Lambda en producción sigue con los defaults antiguos hasta ejecutar el despliegue coordinado; al aplicar Terraform se rotan `JWT_SECRET` y `HASHIDS_SALT`, lo que invalida todas las sesiones JWT y requiere avisar re-login general. `HASHIDS_SALT` solo afecta IDs ofuscados en tránsito; las claves DynamoDB usan IDs numéricos.
- **FCM:** por decisión del dueño (2026-12-16), FCM se queda **local por ahora**: no se migra a SSM Parameter Store en Fase 4. Se mantiene la carga desde `backend/src/config/fcm-credentials.json` o `FCM_CREDENTIALS_JSON` en el entorno del Lambda. La migración a SSM queda diferida.

### Uploads sin disco

- Se eliminaron `multer`, `upload.middleware.ts`, los endpoints legacy `POST /productos/:id/imagen`, `POST /sucursal/:id/logo`, `POST /cliente/pedidos/:id/comprobante`, el presign genérico `/uploads/presign`, el servido estático `/uploads/*` de Express y las lecturas locales de comprobantes (`resolverComprobantePrivado`/`sendFile`). El backend no escribe archivos a disco en producción.
- Flujo único **presign → PUT directo a S3 → confirmación**:
  - `POST .../presign-*` valida autenticación/rol, MIME permitido y tamaño `1..10MB`; genera una URL PUT prefirmada (15 min) que firma `Content-Type` y `Content-Length` (`signableHeaders`), y una key bajo el recurso propietario: `uploads/productos/{idPro}/...`, `uploads/tienda/{idSuc}/...` o `comprobantes/{idCliente}/{idPedido}/...`.
  - `POST .../confirmar-*` valida que la key pertenezca exactamente a ese prefijo/recurso, ejecuta `HeadObject` y verifica MIME/tamaño reales (eliminando el objeto si no cumple), guarda la URL pública CloudFront (productos/tienda) o la key privada (comprobante) y elimina el objeto anterior al reemplazar.
  - Los comprobantes se leen únicamente por URL S3 prefirmada emitida tras autorización del backend; nunca se exponen por CloudFront ni en el resolvedor público de imágenes.
- Frontend: `ProductosService`, `SucursalService` y `PedidosClienteService` envían `size` al presign y eliminaron el fallback silencioso a FormData/endpoints legacy; los errores reales se propagan a la UI. La subida usa `PUT` con `Content-Type` y `Content-Length` automático del navegador. `ImagenesService` usa `UPLOADS_CDN_URL` (sin bucket S3 hardcodeado), normaliza URLs legacy de S3 a CloudFront y nunca resuelve claves `comprobantes/` a URL pública. Los DTO de producto/sucursal/pedido también normalizan URLs antiguas al leerlas.

### Bucket privado y CloudFront OAC

- `tienda-donapaty-uploads` se importó al estado de Terraform con `prevent_destroy`, BPA total, ownership `BucketOwnerEnforced` y SSE-S3 AES256. La policy pública anterior se reemplazó por una policy OAC que solo permite `s3:GetObject` a CloudFront (`AWS:SourceArn` de la distribución) sobre `uploads/productos/*` y `uploads/tienda/*`.
- La distribución CloudFront existente tiene un origen S3 adicional con OAC propio y behaviors `/uploads/productos/*` y `/uploads/tienda/*` usando la cache policy optimizada. Los objetos legacy `productos/*` y `tienda/*` se copiaron server-side (sin borrar originales) a `uploads/productos/*` y `uploads/tienda/*` mediante `backend/scripts/migrate-uploads-cdn.js` para que las URLs antiguas normalizadas funcionen. `comprobantes/*` no se copia ni se expone.
- CORS del bucket restringido a orígenes propios (`https://<cloudfront>`, `https://localhost`, `capacitor://localhost` y localhost de desarrollo) con métodos `GET/HEAD/PUT` y headers `Content-Type`/`Accept` (Angular agrega `Accept`).
- Terraform agrega `UPLOADS_CDN_URL` al entorno del Lambda. `scripts/deploy-frontend.ps1`/frontend build no hardcodean el bucket.

## Consecuencias

- **Despliegue coordinado:** el `terraform plan` revisado no destruye recursos (1 alta OAC, 7 cambios in-place). Al aplicar se privatea el bucket y se rota el secreto JWT; el frontend viejo/APK debug dejarían de resolver imágenes o subir archivos hasta desplegar el nuevo backend, frontend y APK release. Orden recomendado en `docs/runbook-uploads-oac.md`.
- **Imágenes existentes:** se copiaron 174 objetos públicos legacy (168 productos + 6 tienda) a `uploads/...` y se verificó que las 164 referencias públicas en DynamoDB (productos/logos) existen; los 6 comprobantes permanecen privados. Los originales legacy se conservan en el bucket (no se borran) hasta validar el corte.
- **FCM local:** queda pendiente para una fase posterior si el dueño decide migrarlo a SSM; no se agregó IAM de SSM ni se eliminó `FCM_CREDENTIALS_JSON` del Lambda.
- **Validación en navegador/dispositivo:** la subida real PUT a S3 con CORS/preflight y la descarga de comprobantes redirigida deben probarse tras el despliegue; las pruebas unitarias cubren contratos, firmas y validaciones.
