import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env';
import { crearValidadorCors } from './config/cors';
import { globalErrorHandler, notFoundHandler } from './middlewares/error.middleware';
import { quitarPrefijoApi } from './utils/api-prefix';
import { BUILD_VERSION } from './utils/build-info';
import { logInfo } from './utils/logger';

// Routes
import { authRoutes } from './modules/auth/auth.routes';
import { productosRoutes } from './modules/productos/productos.routes';
import { catalogosRoutes } from './modules/catalogos/catalogos.routes';
import { empleadosRoutes } from './modules/empleados/empleados.routes';
import { cajaRoutes } from './modules/caja/caja.routes';
import { ventasRoutes } from './modules/ventas/ventas.routes';
import { adminPedidosRoutes, clientePedidosRoutes } from './modules/pedidos/pedidos.routes';
import { adminConfiguracionRoutes, clienteConfiguracionRoutes } from './modules/configuracion/configuracion.routes';
import notificacionesRoutes from './modules/notificaciones/notificaciones.routes';
import { mermasRoutes } from './modules/mermas/mermas.routes';
import { fiadosRoutes } from './modules/fiados/fiados.routes';
import { clientesRoutes } from './modules/clientes/clientes.routes';

const app = express();
app.set('trust proxy', 1);

const esOrigenPermitido = crearValidadorCors({ nodeEnv: env.NODE_ENV, clientUrl: env.CLIENT_URL });

function validarOrigen(origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) {
  if (esOrigenPermitido(origin)) return callback(null, true);
  return callback(new Error(`Origen no permitido por CORS: ${origin}`));
}

app.use((req, res, next) => {
  const entrante = req.headers['x-request-id'];
  const requestId =
    typeof entrante === 'string' && /^[A-Za-z0-9._-]{8,128}$/.test(entrante) ? entrante : crypto.randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
});

// CloudFront envía /api/* a la API Gateway; Express acepta /api/... y rutas directas.
app.use((req, _res, next) => {
  req.url = quitarPrefijoApi(req.url);
  next();
});

app.use((req, res, next) => {
  const inicio = Date.now();
  res.on('finish', () => {
    if (env.NODE_ENV !== 'test') {
      logInfo('http_request', {
        requestId: res.locals.requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - inicio,
      });
    }
  });
  next();
});

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: validarOrigen, credentials: true }));
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));

// Los archivos públicos (productos/tienda) se sirven por CloudFront OAC y los
// comprobantes privados solo mediante URL prefirmada autenticada.

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', version: BUILD_VERSION });
});

// Rutas de la API
app.use('/auth', authRoutes);
app.use('/', productosRoutes);
app.use('/', catalogosRoutes);
app.use('/empleados', empleadosRoutes);
app.use('/caja', cajaRoutes);
app.use('/ventas', ventasRoutes);
app.use('/cliente/pedidos', clientePedidosRoutes);
app.use('/admin/pedidos', adminPedidosRoutes);
app.use('/configuracion', adminConfiguracionRoutes);
app.use('/cliente', clienteConfiguracionRoutes);
app.use('/notificaciones', notificacionesRoutes);
app.use('/mermas', mermasRoutes);
app.use('/fiados', fiadosRoutes);
app.use('/clientes', clientesRoutes);

// Manejadores de 404 y errores globales
app.use(notFoundHandler);
app.use(globalErrorHandler);

export { app };
