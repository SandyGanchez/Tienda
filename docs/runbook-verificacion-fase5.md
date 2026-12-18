# Runbook — Verificación Fase 5 (DynamoDB Local, dinero y roles)

## Prerrequisitos

- Node 24+ (probado con Node 26.8.1 local y CI Node 24).
- Docker disponible para la integración DynamoDB Local.
- Para Terraform: CLI `terraform` y perfil `terra-profile` (solo si se revisa plan; **no aplicar en Fase 5**). Desde Fase 6 el state es remoto: ver `docs/runbook-verificacion-fase6.md`.

## 1. Verificación completa local

```bash
npm run format:check
npm run verify
```

`verify` ejecuta lint Angular, Prettier, typecheck backend, Jest (unitarias) y build Angular.

## 2. Tests de integración DynamoDB Local (Docker)

```bash
docker run -d --name tienda-dynamodb-local -p 8000:8000 amazon/dynamodb-local
cd backend
npm run test:integration
docker rm -f tienda-dynamodb-local
```

Variables usadas por `jest.integration.config.js`:

- `DYNAMODB_ENDPOINT` (default `http://127.0.0.1:8000`)
- `DYNAMODB_TABLE` (default `tienda-integration-test`; el test crea y elimina la tabla)

La suite cubre:

- paginación real multi-página con `ExclusiveStartKey` y cursor opaco;
- `BatchGet` de productos y rechazo de más de 100 claves;
- venta atómica: stock, caja, idempotencia `IDEMP#uuid` y concurrencia con el mismo UUID;
- sobreventa sin efectos parciales;
- cancelación que restaura stock/caja una sola vez y rechaza doble cancelación/concurrencia;
- expiración de pedidos vencida con restauración de stock idempotente ante concurrencia.

En GitHub Actions el job `backend-integration` levanta `amazon/dynamodb-local` en el puerto 8000 y ejecuta `npm run test:integration`.

## 3. Verificación de configuración de sucursal y roles

- El backend falla al arrancar si falta `DEFAULT_SUCURSAL_ID` o no es entero positivo (`backend/tests/config/env.spec.ts`).
- `config/sucursal.ts` valida/normaliza el valor usado por sesiones y servicios.
- Matriz de autorización: `tests/security/authorization-matrix.spec.ts` recorre endpoints públicos, admin, POS y cliente para roles `ADMINISTRADOR`, `CAJERO`, cliente y empleado sin rol.
- `grep -RInE "idSuc\s*\|\|\s*1|idSuc\s*=\s*1|SUC#1" backend/src` no debe encontrar defaults/hardcodes de sucursal (se conservan solo comentarios/keys genéricas).
- `grep -RInw "any" backend/src` debe devolver 0.

## 4. Terraform (sin apply)

```powershell
cd terraform
terraform fmt -check variables.tf lambda.tf
terraform validate
terraform plan
```

`DEFAULT_SUCURSAL_ID` se inyecta al Lambda desde `var.default_sucursal_id` (default `1`, validado entero positivo). El plan de Fase 4+5 debe revisarse sin destroys antes de la ventana de aplicación; **no ejecutar `terraform apply` ni deploy en Fase 5**.

## 5. Pendientes operativos heredados (no ejecutados)

- Aplicar Terraform de Fase 4+5 y desplegar backend/frontend/APK en ventana coordinada (`docs/runbook-uploads-oac.md`).
- Tras rotación de `JWT_SECRET`/`HASHIDS_SALT`, avisar re-login general.
- Validación real en navegador/dispositivo de OAC/CORS/comprobantes y checklist de `docs/runbook-apk-release.md`.
- Aplicar branch protection en `develop`/`main` con token admin.
