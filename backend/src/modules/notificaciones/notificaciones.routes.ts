import { Router } from 'express';
import { notificacionesController } from './notificaciones.controller';
import { autenticarCualquiera } from '../../middlewares/auth.middleware';
import { validarBody, validarParams } from '../../middlewares/validate.middleware';
import { registrarTokenSchema, eliminarTokenParamsSchema } from '../../schemas/notificaciones.schema';

const router = Router();

router.post('/token', autenticarCualquiera, validarBody(registrarTokenSchema), notificacionesController.registrarToken);
router.delete(
  '/token/:token',
  autenticarCualquiera,
  validarParams(eliminarTokenParamsSchema),
  notificacionesController.eliminarToken,
);
router.post('/test', autenticarCualquiera, notificacionesController.enviarPrueba);

export default router;
