import { Router } from 'express';
import { mermasController } from './mermas.controller';
import { autenticar, rolesPos } from '../../middlewares/auth.middleware';
import { validarBody, validarParams, validarQuery } from '../../middlewares/validate.middleware';
import { registrarMermaSchema, actualizarEstadoMermaSchema, listarMermasQuerySchema } from '../../schemas/merma.schema';
import { idParamSchema } from '../../schemas/common.schema';

const router = Router();

router.post(
  '/',
  autenticar,
  rolesPos,
  validarBody(registrarMermaSchema),
  mermasController.registrar.bind(mermasController),
);
router.get(
  '/',
  autenticar,
  rolesPos,
  validarQuery(listarMermasQuerySchema),
  mermasController.listar.bind(mermasController),
);
router.get(
  '/resumen',
  autenticar,
  rolesPos,
  validarQuery(listarMermasQuerySchema),
  mermasController.resumen.bind(mermasController),
);
router.get('/:id', autenticar, rolesPos, validarParams(idParamSchema), mermasController.detalle.bind(mermasController));
router.patch(
  '/:id/estado',
  autenticar,
  rolesPos,
  validarParams(idParamSchema),
  validarBody(actualizarEstadoMermaSchema),
  mermasController.actualizarEstado.bind(mermasController),
);

export const mermasRoutes = router;
