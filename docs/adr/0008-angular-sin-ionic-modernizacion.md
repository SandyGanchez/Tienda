# ADR 0008 — Angular sin Ionic y modernización (Fase 8, implementado)

- **Fecha:** 2026-12-17
- **Estado:** Implementado en Fase 8 (2026-12-18) en la rama `feat/fase8-angular-sin-ionic`.

## Decisión

- El frontend se mantiene en **Angular 20** con Tailwind CSS y Capacitor; **no se migra a React**.
- Se eliminó por completo Ionic (`@ionic/angular`, `@ionic/angular-toolkit`, `@ionic/pwa-elements`, `ionicons`, `ionic.config.json`, tags `ion-*`, `IonicModule`, `IonicRouteStrategy`, estilos y polyfills de Ionic) y se construyó un UI kit propio en `src/app/shared/ui` y componentes compartidos.
- Modernización Angular aplicada:
  - Componentes **standalone** en toda la aplicación; se eliminaron todos los `*.module.ts` y `*-routing.module.ts`.
  - Bootstrap con `bootstrapApplication` + `app.config.ts` (`provideZonelessChangeDetection`, `provideRouter` con `PreloadAllModules`, `provideHttpClient` + interceptores) y rutas lazy con `loadComponent` preservando guards y subrutas.
  - Modo **zoneless** en producción: `zone.js` quedó solo como `devDependency` para Karma. Se añadió `ZonelessRefreshService` + `ZonelessRefreshInterceptor` como puente para que las respuestas HTTP y las operaciones asíncronas nativas refresquen las vistas; los componentes con estado asíncrono propio (login/biometría, perfil, configuración de tienda, catálogo en scroll infinito, cajero, productos) notifican el refresco explícitamente. El servicio `ToastService` y el carrito usan signals.
  - Builder `@angular/build:application` y `@angular/build:dev-server` / `@angular/build:karma`; se retiró `@angular-devkit/build-angular` y `src/polyfills.ts` del build de producción.
- UI propia:
  - `UiToastComponent`/`ToastService` (un solo toast activo, API compatible `create/present/dismiss/onDidDismiss`, botones y auto-cierre), `UiSpinnerComponent`, `UiSkeletonComponent`, `UiToggleComponent` (`ControlValueAccessor`).
  - `ModalShellComponent`, `CustomSelectComponent`, `CustomDatepickerComponent` (input `type="date"` nativo), `ConfirmDialogComponent` + `DialogService`, `ProductCardComponent` y shells `AdminShell`/`ClienteShell` con Tailwind y soporte safe-area.
  - La cámara web usa Capacitor Camera con `webUseInput`/input `capture` (sin `@ionic/pwa-elements`).
- Bug del catálogo móvil y paginación backend:
  - `GET /public/productos?limit=16&cursor=...` devuelve `{ items, nextCursor, hasMore, categorias }`; el cursor es opaco (DynamoDB `LastEvaluatedKey`) y admite `q`, `idCat` e `idMarca`. Sin parámetros de paginación conserva la respuesta legacy en arreglo para compatibilidad con clientes anteriores/checkout.
  - El frontend consume páginas con `CatalogoPublicoService`, hace scroll infinito con IntersectionObserver, debounce de búsqueda y filtros por categoría enviados al backend; ya no corta un arreglo local.
  - Optimización posterior: la paginación usa siempre la tabla principal con lectura consistente y filtros `idCat`/`idMarca` en DynamoDB (mismo orden por SK para “Todos” y categoría, sin GSI1); `categorias` solo viaja en la primera página (el cliente conserva las ya cargadas) y `q` normaliza acentos y exige todos los términos en cualquier orden. Desplegado en Lambda `1.0.0+39ed3f6`.
  - La barra de navegación inferior pasó de `position: fixed` a flujo flex (`shrink-0`) dentro de `ClienteShell`, con `main` en `min-h-0 overflow-y-auto`, de modo que la última fila del catálogo queda visible y su botón `+` responde. El E2E móvil 390×844 verifica geometría y botón `+` de la última tarjeta.
- División de páginas críticas:
  - `ProductosPage` (de 1089 líneas TS / 619 HTML a 366 TS / ~197 HTML) delega el formulario y escaneo de producto en `ProductoFormModalComponent`; el padre conserva listado, filtros, alta rápida y eliminación.
  - `CajeroPage` (de 1731 TS / 1588 HTML a 1561 TS / 382 HTML) se dividió en `PosTicketComponent`, `PosCobroModalComponent`, `PosMovimientoModalComponent`, `PosCorteModalComponent`, `PosAbonoModalComponent` y `PosConflictosModalComponent`; la lógica de escaneo y carrito se extrajo a `PosScannerService` y `pos-cart.ts` (con tests).
  - Los servicios extraídos y utilidades son testeables de forma aislada (`pos-cart.spec.ts`, `producto-form-modal.component.spec.ts`, `toast.service.spec.ts`, `toggle.component.spec.ts`).

## Métricas antes/después

| Métrica | Antes (develop `08ad934`) | Después (Fase 8) |
|---|---|---|
| Bundle inicial (raw / transfer estimado) | 992.31 kB / 239.57 kB | 561.82 kB / 141.35 kB |
| Polyfills de producción | ~1.04 MB (zone.js) | 0 bytes (sin polyfills) |
| Archivos TS/HTML/SCSS > 1000 líneas | 3 | 1 (`cajero.page.ts` en refactor incremental) |
| Archivos > 500 líneas | 15 | 12 |
| Coincidencias de `any` en `src/app/**/*.ts` | 89 | 78 |
| Dependencias Ionic / `ionicons` | 4 paquetes | 0 (solo `@ionic/cli-framework-output` transitivo de `@capacitor/cli`) |

Validación: `npm run verify` (lint, format, backend), Karma **131/131**, Playwright E2E **12/12** (incluye móvil 390×844 del catálogo), build de producción con `@angular/build:application`. Desplegado en producción con backend Lambda `1.0.0+4f33963`, OTA `20261218.191324` y APK **v1.1.3 (build 5)** con el bundle embebido; validación de producción 8/8 y smoke móvil del catálogo (scroll por cursor, búsqueda y filtro de categoría) correctos.

## Deuda remanente medida

- `cajero.page.ts` sigue siendo grande (lógica de caja/venta/offline); siguiente corte recomendado: extraer `PosCajaFacade`/servicios de dominio y migrar estado a signals.
- `ProductoFormModalComponent` concentra el flujo de alta/edición/escaneo de producto; se puede subdividir en subcomponentes de identificación, precios y fotografía.
- Plantillas grandes pendientes de dividir en slices posteriores: `historial-ventas.page.html`, `admin-shell.component.html`, `fiados.page.html`, `pedido-detalle.page.html`, `pedido-online-detalle.page.html`, `mermas.page.html`, `detalle-venta.page.html`.
- Adoptar `ChangeDetectionStrategy.OnPush` de forma gradual junto con signals en cada slice; hoy el modo zoneless usa refresco explícito para no romper los flujos existentes.
