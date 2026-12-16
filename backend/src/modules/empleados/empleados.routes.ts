import { Router } from 'express';
import { empleadosController } from './empleados.controller';
import { autenticar, autorizarRoles } from '../../middlewares/auth.middleware';
import { validarBody, validarParams } from '../../middlewares/validate.middleware';
import {
  crearEmpleadoSchema,
  actualizarEmpleadoSchema,
  cambiarEstadoEmpleadoSchema,
} from '../../schemas/empleado.schema';
import { idParamSchema } from '../../schemas/common.schema';
import { ROL_ADMINISTRADOR } from '../../shared/roles';

const router = Router();
const soloAdmin = autorizarRoles(ROL_ADMINISTRADOR);

router.get('/', autenticar, soloAdmin, empleadosController.listar.bind(empleadosController));
router.post(
  '/',
  autenticar,
  soloAdmin,
  validarBody(crearEmpleadoSchema),
  empleadosController.crear.bind(empleadosController),
);
router.put(
  '/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(actualizarEmpleadoSchema),
  empleadosController.actualizar.bind(empleadosController),
);
router.patch(
  '/:id/estado',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(cambiarEstadoEmpleadoSchema),
  empleadosController.cambiarEstado.bind(empleadosController),
);

export const empleadosRoutes = router;
