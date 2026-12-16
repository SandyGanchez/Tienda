import { Router } from 'express';
import { pedidosController } from './pedidos.controller';
import { autenticar, autenticarCliente, soloAdministrador } from '../../middlewares/auth.middleware';
import { crearPedidoLimiter } from '../../middlewares/rate-limit.middleware';
import { validarBody, validarParams, validarQuery } from '../../middlewares/validate.middleware';
import {
  crearPedidoSchema,
  rechazarPedidoSchema,
  cancelarPedidoAdminSchema,
  presignComprobanteSchema,
  confirmarComprobanteSchema,
  comprobanteQuerySchema,
} from '../../schemas/pedido.schema';
import { idParamSchema } from '../../schemas/common.schema';

const clienteRouter = Router();
const adminRouter = Router();

// Rutas Cliente
clienteRouter.post(
  '/',
  autenticarCliente,
  crearPedidoLimiter,
  validarBody(crearPedidoSchema),
  pedidosController.crearPedido.bind(pedidosController),
);
clienteRouter.get('/', autenticarCliente, pedidosController.listarPedidosCliente.bind(pedidosController));
clienteRouter.get(
  '/:id',
  autenticarCliente,
  validarParams(idParamSchema),
  pedidosController.obtenerPedidoCliente.bind(pedidosController),
);
clienteRouter.post(
  '/:id/cancelar',
  autenticarCliente,
  validarParams(idParamSchema),
  pedidosController.cancelarPedidoCliente.bind(pedidosController),
);
clienteRouter.post(
  '/:id/presign-comprobante',
  autenticarCliente,
  validarParams(idParamSchema),
  validarBody(presignComprobanteSchema),
  pedidosController.presignComprobante.bind(pedidosController),
);
clienteRouter.post(
  '/:id/confirmar-comprobante',
  autenticarCliente,
  validarParams(idParamSchema),
  validarBody(confirmarComprobanteSchema),
  pedidosController.confirmarComprobante.bind(pedidosController),
);
clienteRouter.get(
  '/:id/comprobante',
  autenticarCliente,
  validarParams(idParamSchema),
  validarQuery(comprobanteQuerySchema),
  pedidosController.verComprobanteCliente.bind(pedidosController),
);

// Rutas Admin
adminRouter.get('/', autenticar, soloAdministrador, pedidosController.listarPedidosAdmin.bind(pedidosController));
adminRouter.get(
  '/:id',
  autenticar,
  soloAdministrador,
  validarParams(idParamSchema),
  pedidosController.obtenerPedidoAdmin.bind(pedidosController),
);
adminRouter.get(
  '/:id/comprobante',
  autenticar,
  soloAdministrador,
  validarParams(idParamSchema),
  validarQuery(comprobanteQuerySchema),
  pedidosController.verComprobanteAdmin.bind(pedidosController),
);
adminRouter.post(
  '/:id/rechazar',
  autenticar,
  soloAdministrador,
  validarParams(idParamSchema),
  validarBody(rechazarPedidoSchema),
  pedidosController.rechazarPedidoAdmin.bind(pedidosController),
);
adminRouter.post(
  '/:id/cancelar',
  autenticar,
  soloAdministrador,
  validarParams(idParamSchema),
  validarBody(cancelarPedidoAdminSchema),
  pedidosController.cancelarPedidoAdmin.bind(pedidosController),
);
adminRouter.post(
  '/:id/aprobar',
  autenticar,
  soloAdministrador,
  validarParams(idParamSchema),
  pedidosController.aprobarPedidoAdmin.bind(pedidosController),
);
adminRouter.post(
  '/:id/listo',
  autenticar,
  soloAdministrador,
  validarParams(idParamSchema),
  pedidosController.cambiarEstadoListo.bind(pedidosController),
);
adminRouter.post(
  '/:id/entregar',
  autenticar,
  soloAdministrador,
  validarParams(idParamSchema),
  pedidosController.cambiarEstadoEntregar.bind(pedidosController),
);

export const clientePedidosRoutes = clienteRouter;
export const adminPedidosRoutes = adminRouter;
