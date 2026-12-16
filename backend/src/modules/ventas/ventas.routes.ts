import { Router } from 'express';
import { ventasController } from './ventas.controller';
import { autenticar, autorizarRoles, rolesPos } from '../../middlewares/auth.middleware';
import { validarBody, validarParams } from '../../middlewares/validate.middleware';
import { crearVentaSchema, cancelarVentaSchema } from '../../schemas/venta.schema';
import { idParamSchema } from '../../schemas/common.schema';
import { ROL_ADMINISTRADOR } from '../../shared/roles';

const router = Router();
const soloAdmin = autorizarRoles(ROL_ADMINISTRADOR);

router.post('/', autenticar, rolesPos, validarBody(crearVentaSchema), ventasController.crear.bind(ventasController));
router.get('/', autenticar, rolesPos, ventasController.listar.bind(ventasController));
router.get('/:id', autenticar, rolesPos, validarParams(idParamSchema), ventasController.detalle.bind(ventasController));
router.post(
  '/:id/cancelar',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(cancelarVentaSchema),
  ventasController.cancelar.bind(ventasController),
);

export const ventasRoutes = router;
