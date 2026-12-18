import { Router } from 'express';
import { productosController } from './productos.controller';
import { autenticar, autorizarRoles, rolesPos } from '../../middlewares/auth.middleware';
import { validarBody, validarParams, validarQuery } from '../../middlewares/validate.middleware';
import {
  crearProductoSchema,
  actualizarProductoSchema,
  productosPublicosQuerySchema,
} from '../../schemas/producto.schema';
import {
  idParamSchema,
  codigoParamSchema,
  presignImagenBodySchema,
  confirmarImagenBodySchema,
} from '../../schemas/common.schema';
import { ROL_ADMINISTRADOR } from '../../shared/roles';

const router = Router();
const soloAdmin = autorizarRoles(ROL_ADMINISTRADOR);

// Públicos
router.get(
  '/public/productos',
  validarQuery(productosPublicosQuerySchema),
  productosController.listarPublico.bind(productosController),
);

// POS
router.get('/pos/productos', autenticar, rolesPos, productosController.listarPos.bind(productosController));

// Admin
router.get('/productos', autenticar, soloAdmin, productosController.listarAdmin.bind(productosController));
router.get(
  '/productos/qr/:codigo',
  autenticar,
  soloAdmin,
  validarParams(codigoParamSchema),
  productosController.buscarPorQR.bind(productosController),
);
router.get(
  '/productos/externo/:codigo',
  autenticar,
  soloAdmin,
  validarParams(codigoParamSchema),
  productosController.consultarExterno.bind(productosController),
);

router.post(
  '/productos',
  autenticar,
  soloAdmin,
  validarBody(crearProductoSchema),
  productosController.crear.bind(productosController),
);
router.post(
  '/productos/:id/presign-imagen',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(presignImagenBodySchema),
  productosController.presignImagen.bind(productosController),
);
router.post(
  '/productos/:id/confirmar-imagen',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(confirmarImagenBodySchema),
  productosController.confirmarImagen.bind(productosController),
);

router.put(
  '/productos/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(actualizarProductoSchema),
  productosController.actualizar.bind(productosController),
);
router.delete(
  '/productos/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  productosController.eliminar.bind(productosController),
);

export const productosRoutes = router;
