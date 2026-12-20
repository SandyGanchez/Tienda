import { Router } from 'express';
import { clientesController } from './clientes.controller';
import { autenticar, autorizarRoles } from '../../middlewares/auth.middleware';
import { validarBody, validarParams, validarQuery } from '../../middlewares/validate.middleware';
import { idParamSchema } from '../../schemas/common.schema';
import {
  actualizarClienteSchema,
  cambiarEstadoClienteSchema,
  crearClienteSchema,
  listarClientesQuerySchema,
} from '../../schemas/cliente.schema';
import { ROL_ADMINISTRADOR } from '../../shared/roles';

const router = Router();
const soloAdmin = autorizarRoles(ROL_ADMINISTRADOR);

router.get(
  '/',
  autenticar,
  soloAdmin,
  validarQuery(listarClientesQuerySchema),
  clientesController.listar.bind(clientesController),
);
router.post(
  '/',
  autenticar,
  soloAdmin,
  validarBody(crearClienteSchema),
  clientesController.crear.bind(clientesController),
);
router.get(
  '/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  clientesController.obtener.bind(clientesController),
);
router.put(
  '/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(actualizarClienteSchema),
  clientesController.actualizar.bind(clientesController),
);
router.patch(
  '/:id/estado',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(cambiarEstadoClienteSchema),
  clientesController.cambiarEstado.bind(clientesController),
);

export const clientesRoutes = router;
