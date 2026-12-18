import { Router } from 'express';
import { fiadosController } from './fiados.controller';
import { autenticar, rolesPos } from '../../middlewares/auth.middleware';
import { validarBody, validarParams } from '../../middlewares/validate.middleware';
import { registrarAbonoSchema, clienteRapidoSchema, registrarCargoSchema } from '../../schemas/fiado.schema';
import { idParamSchema } from '../../schemas/common.schema';

const router = Router();

router.get('/', autenticar, rolesPos, fiadosController.listarDeudores.bind(fiadosController));
router.get('/resumen', autenticar, rolesPos, fiadosController.resumen.bind(fiadosController));
router.get(
  '/:id/cuenta',
  autenticar,
  rolesPos,
  validarParams(idParamSchema),
  fiadosController.estadoCuenta.bind(fiadosController),
);
router.post(
  '/:id/abono',
  autenticar,
  rolesPos,
  validarParams(idParamSchema),
  validarBody(registrarAbonoSchema),
  fiadosController.registrarAbono.bind(fiadosController),
);
router.post(
  '/:id/cargo',
  autenticar,
  rolesPos,
  validarParams(idParamSchema),
  validarBody(registrarCargoSchema),
  fiadosController.registrarCargo.bind(fiadosController),
);
router.post(
  '/clientes/rapido',
  autenticar,
  rolesPos,
  validarBody(clienteRapidoSchema),
  fiadosController.crearClienteRapido.bind(fiadosController),
);

export const fiadosRoutes = router;
