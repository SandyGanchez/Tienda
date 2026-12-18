# ADR 0008 — Angular se queda y se elimina Ionic (Fase 8, pendiente)

- **Fecha:** 2026-12-17
- **Estado:** Decisión aceptada; implementación pendiente en Fase 8.

## Decisión

- El frontend se mantiene en **Angular** con Tailwind CSS y Capacitor; **no se migra a React**.
- Se eliminará por completo Ionic (`@ionic/angular`, `@ionic/angular-toolkit`, `@ionic/pwa-elements`, `ionicons`, `ionic.config.json`, `ion-*`, `IonicModule`, `IonicRouteStrategy`) y se construirá un UI kit propio en `src/app/shared/ui` (button, input, select, modal, confirm, toast, sheet, card, spinner, badge, tabs, searchbar, iconos SVG propios).
- Modernización Angular por slices: componentes standalone, `OnPush`, signals, zoneless, builder `@angular/build:application`, división de páginas gigantes (públicas → admin → POS/offline), con E2E Playwright verdes en cada corte.
- La ruta `/api` same-origin en web y el origen nativo Android `https://app.donapaty.local` (allowlist CORS/S3, sin `CapacitorHttp`) se mantienen; CSP permitirá `style-src 'unsafe-inline'` solo si el nuevo UI kit lo requiere, sin `unsafe-inline` en scripts.

## Motivo

Unificar la UI (Angular + Tailwind + componentes propios), reducir peso/dependencias, facilitar pruebas y allanar la actualización a Angular 22+ que también resuelve los avisos de herramientas de build detectados en Fase 7.
