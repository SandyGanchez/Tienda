# Tienda Doña Paty — Manual de Arquitectura, Infraestructura y Estándares de Ingeniería

Este documento reúne las directrices técnicas, arquitectura de infraestructura en AWS, modelo de persistencia en DynamoDB (Single Table Design), pipelines de despliegue automatizado, reglas de control de versiones con Git y la integración institucional con GitHub CLI (`gh`).

---

## 1. Visión General del Proyecto

**Tienda Doña Paty** es una solución integral de punto de venta (POS), catálogo digital y gestión de pedidos multiplataforma (Web SPA/PWA y Móvil Android nativo con Capacitor) impulsada por una arquitectura 100% Serverless en la nube de Amazon Web Services (AWS).

### Stack Tecnológico Principal

* **Frontend**: Angular 20 standalone y zoneless (sin Ionic), UI kit propia con TailwindCSS/SCSS, Capacitor 8.
* **Capacidades Móviles / PWA**: Escaneo de códigos de barra/QR con MLKit y polyfill Web, almacenamiento local y sincronización offline con SQLite (`@capacitor-community/sqlite` y `jeep-sqlite`), actualizaciones en vivo Over-The-Air (OTA) con Capgo (`@capgo/capacitor-updater`), notificaciones push vía Firebase Cloud Messaging (FCM), inicio de sesión social con Google.
* **Backend**: Node.js 24.x, TypeScript 5.9, Express 5 empaquetado como AWS Lambda Function vía `@vendia/serverless-express` y compilado con `scripts/build-lambda.js` (`esbuild --target=node24`) con versión real de build inyectada en `/health`.
* **Seguridad y Validación**: Validaciones de esquema con Zod, Hashids para ofuscación de IDs en capas públicas, encriptación de contraseñas con `bcryptjs`, autenticación híbrida (JWT interno + Google OAuth2 Client), CORS exacto por entorno, CSP/headers de seguridad en CloudFront, rate limiting y Helmet.
* **Infraestructura como Código (IaC)**: Terraform (proveedor AWS ~> 6.0) con backend remoto S3 cifrado + lock DynamoDB y CI `fmt`/`validate`/`plan`.

---

## 2. Arquitectura de Infraestructura Cloud (AWS & Terraform)

Toda la infraestructura está provisionada de manera reproducible y versionada en el directorio [`terraform/`](file:///C:/Users/ZEPHYRUS%20G16/Develop/Tienda/terraform).

```mermaid
flowchart TD
    subgraph Clientes["Clientes"]
        Web["Navegador Web (SPA / PWA)"]
        Mobile["App Android (Capacitor)"]
    end

    subgraph Edge["Capa de Borde (Edge & CDN)"]
        CF["Amazon CloudFront (HTTPS CDN)\nPriceClass_100\nTLS 1.2 + CSP/headers\nOAC + /api/* same-origin"]
    end

    subgraph Storage["Almacenamiento Estático (S3)"]
        S3Front["Bucket S3 Frontend\n(tienda-donapaty-frontend)\nAcceso público bloqueado\nSSE-S3, sin versionado"]
        S3Uploads["Bucket S3 Uploads\n(tienda-donapaty-uploads)\nImágenes y Logos\nVersionado + lifecycle 30d\nOAC, CORS restringido"]
    end

    subgraph Compute["Cómputo Serverless"]
        APIGW["Amazon API Gateway HTTP API (v2)\nCORS exacto prod + throttling 25/50"]
        Lambda["AWS Lambda Backend\n(Node.js 24.x | esbuild bundle)\n512 MB RAM | Timeout 29s\nIAM mínimo"]
    end

    subgraph Database["Base de Datos NoSQL"]
        DDB["Amazon DynamoDB Single Table\nPAY_PER_REQUEST\nPK + SK | GSI1 | GSI2\nPITR + deletion protection"]
    end

    Web -->|HTTPS| CF
    Mobile -->|HTTPS same-origin /api| CF
    Mobile -->|OTA / Descargas APK| CF
    CF -->|/api/*| APIGW
    CF -->|Lectura segura via OAC| S3Front
    CF -->|OAC /uploads/productos y /uploads/tienda| S3Uploads
    CF -->|SPA fallback Function solo S3 default| S3Front
    APIGW -->|Proxy HTTP| Lambda
    Lambda -->|Query / Get / TransactWrite / BatchGet| DDB
    Lambda -->|Presigned URLs / Uploads| S3Uploads
```

### Componentes de Infraestructura

1. **Amazon CloudFront Distribution**:
   * **Seguridad**: Fuerza HTTPS (`redirect-to-https`), certificado por defecto de CloudFront (AWS fuerza TLSv1 mientras no haya dominio propio + certificado ACM; TLSv1.2+ pendiente de dominio), OAC exclusivo para S3 y Response Headers Policy con CSP, HSTS, `nosniff`, `Referrer-Policy`, `X-Frame-Options` y `Permissions-Policy`.
   * **API same-origin**: behavior `/api/*` hacia API Gateway HTTP API (sin caché, `Managed-AllViewerExceptHostHeader`) para que web y Capacitor usen `https://<cloudfront>/api`; Express normaliza el prefijo `/api`.
   * **Soporte SPA Routing**: CloudFront Function `viewer-request` solo en el behavior S3 default reescribe rutas sin extensión a `/index.html`; no se usa `custom_error_response` global para no alterar 403/404 de la API.
   * **Caché**: `index.html`, `version.json`, `updates/version.json` y service worker sin caché; bundles JS/CSS, fuentes woff2 con hash, uploads y `/downloads/*` con caché optimizada.
   * **Distribución OTA y APKs**: Sirve los bundles de actualización en vivo (`/updates/*`) y los binarios de la aplicación Android (`/downloads/tienda-donapaty.apk`).

2. **Amazon API Gateway (HTTP API v2)**:
   * Enrutamiento `$default` de baja latencia integrado con AWS Lambda.
   * CORS exacto en producción (solo el dominio CloudFront configurado, sin localhost); en dev conserva localhost. Throttling nativo del stage: 25 req/s sostenido y 50 de ráfaga (configurable, sin WAF).

3. **AWS Lambda**:
   * Runtime: `nodejs24.x`.
   * Bundle: `node scripts/build-lambda.js` ejecuta `esbuild src/lambda.ts --bundle --platform=node --target=node24 --format=cjs --outfile=dist/index.js` e inyecta `package.json+gitSha` para `/health`; se empaqueta en `lambda.zip`.
   * IAM de mínimo privilegio: DynamoDB solo tabla/índices y acciones usadas (sin `Scan` ni `PartiQL`), S3 solo prefijos `uploads/productos/*`, `uploads/tienda/*` y `comprobantes/*`, logs solo su log group con retención corta. Logs JSON estructurados y request id.

4. **Amazon S3**:
   * Bucket de Frontend: Bloqueo total de acceso público (`block_public_acls`, `block_public_policy`, `ignore_public_acls`, `restrict_public_buckets`), propiedad forzada (`BucketOwnerEnforced`), SSE-S3 y **sin versionado** (build reproducible).
   * Bucket de Multimedia / Uploads: privado con BPA, SSE-S3, versionado activado con expiración de versiones anteriores a 30 días, CORS restringido a orígenes propios y acceso público vía CloudFront OAC; comprobantes solo por URL prefirmada.

---

## 3. Base de Datos: DynamoDB Single Table Design (STD)

El backend utiliza **Single Table Design (STD)** en Amazon DynamoDB para consolidar todas las entidades de negocio en una única tabla altamente optimizada (`tienda-donapaty-table-production`).

### ⚠️ REGLA DE ORO DE PERSISTENCIA: `Query` SIEMPRE, `Scan` NUNCA

> [!CAUTION]
> **Prohibición Terminante de `ScanCommand`**
> En este proyecto **NO se utiliza `Scan` bajo ninguna circunstancia** en las consultas operativas o de negocio.
> * Un `Scan` recorre todos los elementos de la tabla completa de forma no indexada, lo que resulta en costos exponenciales ($O(N)$ RCU consumidos), latencias impredecibles y saturación de cuotas.
> * **Todas las lecturas deben implementarse obligatoriamente mediante `GetCommand` o `QueryCommand`** utilizando la clave primaria (`PK` y `SK`) o los Índices Secundarios Globales (`GSI1` y `GSI2`).
> * La clase base [`BaseDynamoRepository`](file:///C:/Users/ZEPHYRUS%20G16/Develop/Tienda/backend/src/db/base.repository.ts) expone intencionalmente únicamente `getByKey` y `queryItems`. No existe ningún método `scan` en la capa de persistencia.

### Principios de Consulta y Consistencia en DynamoDB

1. **Lecturas Consistentes**: En consultas directas sobre la tabla principal (`PK`/`SK`), se utiliza `consistentRead: true` para evitar inconsistencias en el inventario de productos, sesiones de caja y autorización. En los GSIs se mantiene la consistencia eventual inherente de DynamoDB.
2. **Atomicidad con Transacciones**: Las operaciones críticas (como creación de ventas que descuentan existencia de inventario, o registro de usuarios con validación de correo único) se ejecutan de manera atómica mediante `TransactWriteCommand` (`executeTransaction` en el repositorio base).
3. **Generador de Secuencias e IDs Correlativos**: Para mantener compatibilidad con identificadores numéricos amigables (`idPro`, `idVenta`, `idSuc`), se utiliza un patrón de contadores atómicos en la partición `PK = 'COUNTERS'`, actualizados con expresiones atómicas `ADD currentId :inc`.

### Esquema de Claves y Patrones de Acceso (STD)

| Entidad / Dominio | `PK` (Partition Key) | `SK` (Sort Key) | `GSI1PK` | `GSI1SK` | `GSI2PK` | `GSI2SK` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sucursal** | `SUC#<idSuc>` | `METADATA` | `SUCURSALES` | `<nombreSuc>` | — | — |
| **Cargo** | `SUC#<idSuc>` | `CARGO#<idCargo>` | `CARGOS` | `<nombreCargo>` | — | — |
| **Empleado** | `EMP#<idEmp>` | `PROFILE` | `SUC#<idSuc>#EMPLEADOS` | `<apellidoPat>#<nombre>` | `EMAIL#<correo>` | `EMP#<idEmp>` |
| **Cliente** | `CLI#<idCliente>` | `PROFILE` | `CLIENTES` | `<apellidoPat>#<nombre>` | `EMAIL#<correo>` | `CLI#<idCliente>` |
| **Categoría** | `SUC#<idSuc>` | `CAT#<idCat>` | `SUC#<idSuc>#CATEGORIAS` | `<nombreCat>` | — | — |
| **Marca** | `SUC#<idSuc>` | `MARCA#<idMarca>` | `SUC#<idSuc>#MARCAS` | `<nombreMarca>` | — | — |
| **Producto** | `SUC#<idSuc>` | `PROD#<idPro>` | `CAT#<idCat>#PRODS` | `<nombrePro>` | `QR#<codigoQR>` | `PROD#<idPro>` |
| **Venta** | `SUC#<idSuc>` | `VENTA#<idVenta>` | `SUC#<idSuc>#VENTAS` | `<fechaIso>` | `SESION#<idSesion>` | `VENTA#<idVenta>` |
| **Pedido Cliente** | `CLI#<idCliente>` | `PEDIDO#<idPedido>` | `SUC#<idSuc>#PEDIDOS` | `<estado>#<fechaIso>` | — | — |
| **Sesión Caja** | `SUC#<idSuc>` | `SESION#<idSesion>` | `SUC#<idSuc>#SESIONES` | `<fechaApertura>` | — | — |
| **Movimiento Caja**| `SUC#<idSuc>` | `MOVIMIENTO#<idMov>`| `SESION#<idSesion>#MOV` | `<fecha>` | — | — |
| **Token FCM** | `CLI#<id>` / `EMP#<id>` | `FCM#<token>` | — | — | — | — |
| **Unicidad de Email**| `UNIQUE_EMAIL#<email>` | `EMAIL` | — | — | — | — |
| **Idempotencia** | `IDEMP#<uuid>` | `<operacion>` | — | — | — | — |
| **Contadores** | `COUNTERS` | `<nombreSecuencia>` | — | — | — | — |

---

## 4. Pipelines y Scripts de Despliegue

El proyecto cuenta con scripts de despliegue en PowerShell dentro de [`scripts/`](file:///C:/Users/ZEPHYRUS%20G16/Develop/Tienda/scripts) para orquestar la compilación, actualización en vivo y publicación en AWS.

### 4.1 Despliegue de Frontend (Web SPA + Paquete OTA Móvil)

Ejecutable mediante:
```powershell
npm run deploy:frontend
# O directamente:
powershell -ExecutionPolicy Bypass -File scripts/deploy-frontend.ps1 -Profile terra-profile -Region us-east-1
```

**Flujo de ejecución:**
1. Resuelve dinámicamente con `terraform output` sobre el state remoto el nombre del bucket S3 de destino, el ID de distribución de CloudFront y el dominio (sin leer `terraform.tfstate` local; exportar `AWS_PROFILE` o usar `-Profile`).
2. Compila el frontend Angular para producción (`npm run build`).
3. **Genera paquete OTA (Live Update)**: Comprime los archivos de `www/` en un archivo `bundle-<YYYYMMDD.HHmm>.zip` y genera el manifiesto `version.json` en `www/updates/`. La app móvil descarga automáticamente esta versión en caliente sin obligar al usuario a reinstalar el APK.
4. **Sincronización a S3**: Ejecuta `aws s3 sync www/ s3://<bucket> --delete --exclude "downloads/*"`.
5. **Invalidación de Caché**: Solicita una invalidación global en CloudFront (`aws cloudfront create-invalidation --paths "/*"`).

### 4.2 Despliegue de Aplicación Android (APK)

Ejecutable mediante:
```powershell
npm run deploy:apk
# O directamente:
powershell -ExecutionPolicy Bypass -File scripts/deploy-apk.ps1 -Profile terra-profile -Region us-east-1
```

**Flujo de ejecución:**
1. Compila el proyecto Angular con configuración de producción y sincroniza Capacitor (`npx cap sync android`).
2. Compila el APK release firmado con Gradle (`gradlew.bat assembleRelease`).
3. Verifica firma v2/v3, que no sea debuggable y que el manifiesto mantenga `allowBackup=false` y `usesCleartextTraffic=false`.
4. Resuelve bucket, distribución y dominio con `terraform output` sobre el state remoto.
5. Sube `downloads/tienda-donapaty.apk` y una copia versionada `downloads/releases/tienda-donapaty-<version>-<code>.apk`, guarda respaldo local en `backups/releases/` e invalida `/downloads/*`.
6. Publica la URL permanente de descarga directa:
   `https://d1a6rub2w65qdc.cloudfront.net/downloads/tienda-donapaty.apk`.

### 4.3 Despliegue del Backend (AWS Lambda)

1. Compilar y empaquetar el backend con `esbuild`:
   ```powershell
   cd backend
   npm run build:lambda
   ```
2. Aplicar la infraestructura con Terraform (backend remoto S3 + lock DynamoDB; perfil default `ops_profile="free"` sin SNS/alarmas/Budget; `ops_profile="basic"` los activa; empaqueta automáticamente `dist/index.js` en `lambda.zip`):
   ```powershell
   $env:AWS_PROFILE = "terra-profile"
   cd ../terraform
   terraform init
   terraform plan
   terraform apply
   ```

### 4.4 Desarrollo local reproducible, pruebas y auditoría

Requisitos: **Node.js 24+**, Google Chrome (Karma/Playwright) y Docker opcional para DynamoDB Local.

```powershell
npm ci
npm --prefix backend ci
Copy-Item backend/.env.example backend/.env   # ajusta NODE_ENV/CLIENT_URL y valores locales
docker compose up -d dynamodb-local            # DynamoDB Local en 127.0.0.1:8000
npm --prefix backend run dev                   # API local en :3000
npm start                                      # Angular dev server
```

- No uses secretos reales en `.env`: genera `JWT_SECRET` (≥32 caracteres) y `HASHIDS_SALT` (≥16) locales, define `CLIENT_URL=http://localhost:4200` y `DYNAMODB_ENDPOINT=http://127.0.0.1:8000` si trabajas contra DynamoDB Local.
- Variables Terraform principales: `jwt_secret`, `google_client_id`, `google_client_secret`, `hashids_salt` (obligatorias, en `terraform.tfvars` ignorado); `ops_profile` (`free` por defecto, `basic` activa SNS/alarmas/Budget), `alert_email`, `frontend_domain_name`, `default_sucursal_id`, `monthly_budget_limit_usd`, `lambda_log_retention_days`, `api_throttling_rate_limit`, `api_throttling_burst_limit`. Ver `terraform/terraform.tfvars.example`.
- WAF está excluido por coste fijo (~$5/mes): se usa throttling nativo de API Gateway y límite JSON de 256 KB.

Comandos de verificación:

| Comando | Qué valida |
|---|---|
| `npm run verify` | lint Angular, Prettier, typecheck backend, Jest unitario (**51 suites / 383 tests**) y build Angular producción |
| `npm run test:frontend:ci` | Karma headless (**105 tests**, incluye sesión offline y sincronización/conflictos) |
| `npm run build` + `npm run e2e` | Playwright E2E con build producción (**11 tests**): auth/roles/logout, catálogo→carrito→checkout→pedido, POS/caja/todos los métodos/nota/fiado/cancelación/corte/cierre, fiados, CRUD admin con imagen |
| `npm --prefix backend run test:integration` | Integración real con DynamoDB Local (`compose.yaml` o `docker run -p 8000:8000 amazon/dynamodb-local`) |
| `npm audit --omit=dev --audit-level=high` / `npm --prefix backend audit --audit-level=high` | Auditoría de dependencias de producción (frontend) y high+ (backend) |
| `npm --prefix backend run build:lambda` | Bundle Lambda con versión real de build (`package.json+gitSHA`) inyectada en `/health` |

- E2E usa un servidor estático con el build de producción y una API `/api` simulada determinista; los flujos nativos SQLite (offline/sync/conflicto) se cubren con Karma y la integración DynamoDB Local, y requieren validación final en dispositivo real.
- CI (`.github/workflows/ci.yml`): backend, integración DynamoDB Local en Docker, frontend, **E2E Playwright**, Terraform `fmt/validate/plan` y gitleaks. Dependabot (`.github/dependabot.yml`) agrupa actualizaciones npm/Angular/Capacitor/Firebase, GitHub Actions y Terraform.
- La auditoría de producción está limpia de high/critical; el árbol de herramientas de build Angular 20 aún reporta avisos high en dependencias de desarrollo (proxy/tar), que se resolverán con la modernización de Fase 8 y seguimiento Dependabot.
- Legacy eliminado en Fase 7: SQL/migraciones antiguas, `backend/vercel.json`, `backend/api`, `backend/public`, `backend/uploads` local, `partiql.service.ts` y copias locales con PII en `backups/` (los respaldos portables viven cifrados en S3).
- Documentación operativa: [`docs/stack-proyecto.md`](docs/stack-proyecto.md) (stack, herramientas y páginas/consolas), [`docs/plan-traspaso-proyecto.md`](docs/plan-traspaso-proyecto.md) (traspaso de credenciales, secretos y operación), [`docs/adr/`](docs/adr), [`docs/runbook-backups.md`](docs/runbook-backups.md), [`docs/runbook-migracion-cuenta-aws.md`](docs/runbook-migracion-cuenta-aws.md), [`docs/runbook-uploads-oac.md`](docs/runbook-uploads-oac.md), [`docs/runbook-apk-release.md`](docs/runbook-apk-release.md), [`docs/runbook-verificacion-fase5.md`](docs/runbook-verificacion-fase5.md), [`docs/runbook-verificacion-fase6.md`](docs/runbook-verificacion-fase6.md) y [`docs/runbook-verificacion-fase7.md`](docs/runbook-verificacion-fase7.md).

---

## 5. Reglas de Git y Flujo de Trabajo

### Estructura y Jerarquía de Ramas

```mermaid
gitGraph
   commit id: "Init"
   branch develop
   checkout develop
   commit id: "Sprint Base"
   branch feat/caja-pos
   checkout feat/caja-pos
   commit id: "feat(caja): modulo POS"
   commit id: "test(caja): unit tests"
   checkout develop
   merge feat/caja-pos
   branch release/v1.0.0
   checkout release/v1.0.0
   commit id: "release: v1.0.0"
   checkout main
   merge release/v1.0.0 tag: "v1.0.0"
   checkout develop
   merge release/v1.0.0
```

1. **`main`**: Rama de producción 100% estable. **Prohibido hacer commits directos**. Solo recibe cambios fusionados desde `develop` a través de Pull Requests de release etiquetadas.
2. **`develop`**: Rama principal de desarrollo e integración continua. Todos los PRs diarios de características y correcciones se dirigen hacia esta rama.
3. **Ramas de Trabajo (Features / Fixes)**:
   * Nuevas funcionalidades: `feat/<nombre-descriptivo>` o `implementar/<caracteristica-o-solid>`.
   * Correcciones de errores: `fix/<nombre-del-bug>` o `resolver/<error>`.
   * Refactorizaciones: `refactor/<nombre>`.
   * Mantenimiento y tareas de soporte: `chore/<nombre>`.

### Convención de Commits (Conventional Commits)

Todos los mensajes de commit deben respetar el estándar de [Conventional Commits](https://www.conventionalcommits.org/):

```
<tipo>(<alcance>): <descripción concisa en minúsculas e imperativo>

[cuerpo opcional detallando motivación y decisiones clave]

[referencias a issues/PRs opcionales]
```

* **Tipos permitidos**:
  * `feat`: Nueva funcionalidad para el usuario o la API.
  * `fix`: Corrección de un bug o comportamiento anómalo.
  * `refactor`: Cambio en el código que no corrige un bug ni añade una funcionalidad (ej. mejoras SOLID, Clean Code).
  * `test`: Adición o corrección de pruebas unitarias o de integración.
  * `chore`: Cambios de build, scripts, dependencias o herramientas de configuración.
  * `docs`: Cambios exclusivamente en documentación (`README.md`, guías).
  * `style`: Formato de código, espacios en blanco, punto y coma (sin cambios funcionales).
  * `release`: Preparación y lanzamiento de versiones productivas.
* **Alcances comunes (`scope`)**:
  * `frontend`, `backend`, `infra`, `api`, `auth`, `caja`, `pedidos`, `productos`, `catalogos`, `notificaciones`.

---

## 6. Convenciones para Pull Requests con GitHub CLI (`gh`)

El entorno local cuenta con **GitHub CLI (`gh`) instalado y autenticado**. Para mantener un historial impecable y revisiones de código de alto estándar, los Pull Requests deben crearse siguiendo esta guía.

### Reglas para la Creación de PRs

1. **Rama Base**: La rama base debe ser siempre `develop` para el trabajo diario (o `main` para releases de producción).
2. **Título del PR**: Debe seguir la misma convención de commits:
   `feat(scope): descripción` o `fix(scope): descripción`.
3. **Cuerpo del PR Estandarizado**: Debe incluir las secciones:
   * **Contexto / Motivación**: ¿Por qué se realizó el cambio?
   * **Resumen de Cambios Técnicos**: Lista numerada con detalles no obvios y arquitectura afectada.
   * **Verificación y Pruebas**: Comprobación de tests unitarios, builds exitosos e invalidación de caché si aplica.

### Plantilla de Cuerpo de PR

```markdown
### Resumen del Cambio
Breve descripción del propósito de la contribución y funcionalidad cubierta.

### Detalle de Implementación
1. **Módulo A**: Cambios específicos realizados.
2. **Módulo B**: Nuevas interfaces, repositorios o endpoints.
3. **Persistencia DynamoDB**: Nuevas claves PK/SK o GSIs añadidas (garantizando cero Scans).

### Pruebas y Verificación
- [x] Pruebas unitarias y build aprobados (`npm run verify` / `npm run test:frontend:ci`).
- [x] E2E de navegador aprobados (`npm run build && npm run e2e`) si aplica.
- [x] Linter y formato validados (`npm run format:check` / `npm run lint`).
```

### Comando para Crear un PR con `gh`

Para crear un PR de forma rápida utilizando GitHub CLI desde la terminal PowerShell:

```powershell
# Asegurarse de tener la rama sincronizada
git push origin feat/mi-funcionalidad

# Crear el PR hacia develop con el formato estándar
gh pr create `
  --base develop `
  --head feat/mi-funcionalidad `
  --title "feat(productos): implementar busqueda dinamica por codigo QR" `
  --body "### Resumen del Cambio`nImplementa la busqueda rapida en caja mediante QR utilizando GSI2 en DynamoDB.`n`n### Detalle de Implementacion`n1. **DynamoDB**: Se mapea GSI2PK = QR#<codigo> evitando Scans.`n2. **Frontend**: Se integra el escaner con soporte safe-area.`n`n### Pruebas`n- [x] Pruebas unitarias aprobadas.`n- [x] npm run build exitoso."
```

Para crear el PR de forma interactiva en la consola:
```powershell
gh pr create --base develop
```

---

## 7. Buenas Prácticas de Código y Arquitectura Limpia

1. **Principios SOLID**:
   * **S (Single Responsibility)**: Servicios y controladores modulares segregados por dominio (`caja`, `pedidos`, `productos`, `auth`).
   * **O (Open/Closed)**: Proveedores de búsqueda y almacenes extensibles sin modificar el código consumidor.
   * **L (Liskov Substitution)**: Jerarquía de repositorios basada en `BaseDynamoRepository`.
   * **I (Interface Segregation)**: Interfaces separadas para lectura y escritura (ej. `IProductoCatalogReader` e `IProductoCatalogWriter`).
   * **D (Dependency Inversion)**: Contenedor de inyección de dependencias en backend (`container.ts`) y uso de `InjectionToken` en Angular (`tokens.ts`).
2. **Manejo Seguro de Eventos en Plantillas**:
   * En caso de componentes con renderizado dinámico, evitar concatenación de variables directamente en eventos en línea (`onclick`); utilizar atributos de datos (`data-*`) o métodos del componente para prevenir problemas de inyección o sanitización.
3. **Contratos Canónicos y Tipado Estricto**:
   * Todos los payloads de entrada y salida entre frontend y backend se validan con Zod y DTOs canónicos (`toProductoDto`, `toVentaDto`, etc.), eliminando alias o transformaciones redundantes.
