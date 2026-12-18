# ADR 0005 — Correctitud, sucursal única, dinero en centavos y pedidos por casos de uso

- Fecha: 2026-12-16
- Estado: aceptado e implementado (rama `feat/fase5-correctitud-sucursal-dinero`)
- Fase: 5

## Contexto

La Fase 4 dejó pendiente aplicar Terraform y desplegar; el dueño pidió continuar con la Fase 5 y dejar `apply`/deploy para el final. La auditoría de Fase 5 detectó listados que podían truncarse al superar 1 MB en DynamoDB, `idSuc || 1` y `1` dispersos por el backend, rol sin tipo único, cálculos monetarios con `toFixed`/redondeos ad-hoc, venta con lecturas de producto N+1 y posible sobreventa, cancelación no atómica en todos sus efectos, resumen de caja que ocultaba descuadres con `Math.max`, limpieza de pedidos vencidos sin cota y acoplada a GET, y controladores/rutas con validación manual parcial.

## Decisiones

### 1. Paginación DynamoDB explícita

- `db/base.repository.ts` expone:
  - `queryPage`: devuelve `{ items, nextCursor, hasMore }`; el cursor es un `LastEvaluatedKey` serializado en base64url (opaco para el cliente), con límite de página acotado a 100 y validación de cursor/límite (`400` si inválido).
  - `queryAll`: recorre todas las páginas con `ExclusiveStartKey` hasta agotar resultados. Si excede el tope defensivo (`MAX_PAGINAS_DEFENSIVO=100`, `MAX_ELEMENTOS_DEFENSIVO=10000`) lanza `500` explícito; **nunca trunca en silencio**.
  - `queryItems` se conserva como alias compatible que pagina todo.
- Todos los listados de repositorios (productos, categorías, marcas, cargos, empleados, clientes de fiado, historial de cuenta, ventas, caja/sesiones/movimientos, pedidos cliente/admin, mermas, tokens FCM, búsquedas únicas por email/QR) fueron migrados a estas primitivas. Los listados que antes usaban `Limit` como tope de resultados ahora usan `queryPage`.
- Pruebas: unitarias con múltiples páginas simuladas (`tests/db/pagination.spec.ts`) e integración real contra DynamoDB Local en Docker (`tests/integration/dynamodb-local.integration.spec.ts`, job `backend-integration` en CI).

### 2. Sucursal única configurada por entorno

- Nueva variable `DEFAULT_SUCURSAL_ID` validada como entero positivo en `config/env.ts` (fail-fast) y presente en `backend/.env.example`, entorno Lambda de Terraform (`default_sucursal_id`, default `1` con validación) y entornos frontend (`environment.ts`/`environment.prod.ts`).
- `config/sucursal.ts` es el único módulo tipado de sucursal: `SUCURSAL_POR_DEFECTO`, `normalizarIdSucursal`, `idSucursalSesion`.
- Se eliminaron los defaults `idSuc = 1`, `idSuc || 1` y claves `SUC#1` hardcodeadas en productos, caja, empleados, fiados, ventas, auth, seguridad, pedidos y repositorios. Las claves `SUC#<idSuc>` se conservan para una futura multi-sucursal.
- El frontend SQLite usa `environment.DEFAULT_SUCURSAL_ID` como fallback de captura offline.

### 3. Rol único y autorización

- `shared/roles.ts` define el único tipo `Rol = 'ADMINISTRADOR' | 'CAJERO'`, `esRol` y `resolverRolEmpleado`. `auth.types.ts` re-exporta el tipo; `auth.middleware` usa `autorizarRoles(...roles: Rol[])`.
- Nunca se asume `ADMINISTRADOR` por ausencia de cargo: login y middleware devuelven `403`. Los cargos de empleados se resuelven contra el catálogo real de cargos y se rechazan roles no autorizados.
- Matriz de autorización por endpoint y rol en `tests/security/authorization-matrix.spec.ts` (público, admin, POS, cliente y empleado sin rol).

### 4. Dinero, stock y consistencia transaccional

- `utils/money.ts` centraliza la política monetaria: aritmética en centavos enteros, redondeo simétrico mitad fuera de cero con mitigación de error binario (`toFixed(6)`), conversión a unidades solo en frontera de persistencia/API.
- `VentasService` usa `BatchGet` (`ProductoRepository.getProductosByIds`, máximo 100 claves con reintentos de `UnprocessedKeys`), valida explícitamente el límite de 100 ítems de la solicitud y de la transacción DynamoDB (`MAX_ITEMS_TRANSACCION=100`), y valida stock antes de la transacción para dar un error claro.
- `VentaRepository.createVenta` incluye en la misma `TransactWriteItems`:
  - venta con `attribute_not_exists(PK)`,
  - actualización de caja condicionada a sesión `ABIERTA`,
  - decremento de stock con condición atómica `attribute_exists(PK) AND existenciaPro >= :cant` (siempre, incluso si el payload trae `forzarVenta`/`permitirSobregiro`; el flag solo se persiste como auditoría),
  - alta de fiado y movimiento de cuenta cuando aplica,
  - registro de idempotencia `IDEMP#<uuid>` con `attribute_not_exists(PK)` dentro de la misma transacción, con recuperación de la venta existente ante colisión concurrente.
- `VentaRepository.cancelarVenta` revierte venta, stock, caja y fiado en una única transacción condicionada por `estadoVenta`; una segunda cancelación secuencial o concurrente devuelve `409` sin volver a restaurar stock.
- `CajaService.calcularResumenCaja` calcula todos los totales desde ventas y movimientos persistidos (en centavos). Los acumuladores de la sesión son caché verificada: se comparan y cualquier diferencia se expone en `descuadres`; se eliminó el `Math.max` que ocultaba descuadres.
- Fiados calcula saldos en centavos con control optimista del saldo del cliente y recuperación idempotente de abonos; mermas y pagos también usan `money.ts`.

### 5. Pedidos: máquina pura, casos de uso y limpieza local acotada

- `pedidos.service.ts` se redujo a una fachada delgada que orquesta casos de uso en `modules/pedidos/use-cases/` (`CrearPedidoClienteUseCase`, `CancelarPedidoUseCase`, `ComprobantePedidoUseCase`, `AdminPedidosUseCase`, `LiberarPedidosExpiradosUseCase`) y vistas en `pedido.views.ts`.
- `pedido-state.machine.ts` es una máquina de estados pura y extensible (incluye `LISTO`, `EXPIRADO`, `MARCAR_LISTO`, `EXPIRAR`).
- **Pedidos expirados sin EventBridge:** al inicio de los flujos de escritura se ejecuta limpieza local acotada (`limite=25`, consulta GSI1 por estado con `fechaLimitePago <= ahora`). Cada expiración se confirma con condición atómica `estado IN (PENDIENTE_PAGO, PENDIENTE, RECHAZADO) AND fechaLimitePago <= :ahora` y restaura stock en la misma transacción; dos ejecuciones concurrentes no duplican la devolución.
- Los GET no tienen efecto secundario crítico: la limpieza en GET es best-effort en segundo plano (`void Promise.resolve(...).catch(...)`) y las lecturas (`obtenerPedidoSeguro`) ya no escriben en DynamoDB.
- El estado destino `LISTO`/`ENTREGADO` se valida con la máquina de estados y `updateEstado` condiciona por estado esperado (`409` ante carrera).

### 6. SOLID, errores tipados y Zod

- `errors/app-error.ts` define `AppError` tipado; `error.middleware.ts` normaliza `AppError`, `ZodError` y errores DynamoDB (`409`).
- Se añadieron esquemas Zod para body/query/params y middlewares `validarBody`, `validarQuery` y `validarParams` en todas las rutas con entradas (auth, productos, catálogos, empleados, caja, ventas, pedidos, configuración, notificaciones, mermas, fiados).
- Se sustituyeron los `any` de `backend/src` por tipos/interfaces reales (0 coincidencias `\bany\b` en `backend/src`), con inyección explícita de interfaces en controladores y servicios tocados.
- Los DTOs se tiparon por dominio y se mantuvieron las formas de respuesta existentes para compatibilidad de contrato API.

## Consecuencias

- Las listas existentes devuelven todos los elementos (sin cambio de contrato de array) y la paginación por cursor queda disponible a nivel de repositorio; un listado que exceda el tope defensivo falla explícitamente en vez de truncarse.
- `DEFAULT_SUCURSAL_ID` es obligatorio para arrancar el backend (fail-fast). Antes de desplegar hay que aplicar Terraform o configurar la variable en el Lambda; el `apply`/deploy queda pendiente por instrucción del dueño.
- La condición de stock ya no se omite con `forzarVenta`; una venta offline en conflicto sin stock suficiente será rechazada y deberá resolverse/descartarse en el flujo de sincronización.
- Las respuestas de caja incluyen `descuadres` (campo adicional compatible) y los totales reflejan evidencia persistida.
- La integración DynamoDB Local en Docker es parte del CI (`backend-integration`).

## Verificación

- `npm run verify` (lint, Prettier, typecheck backend, Jest, build Angular).
- Karma headless del frontend.
- `terraform fmt -check` y `terraform validate` de archivos versionados; plan sin destroys (apply no ejecutado).
- Job CI `backend-integration` con DynamoDB Local en Docker.
