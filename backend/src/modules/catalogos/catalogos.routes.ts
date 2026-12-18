import { Router } from 'express';
import { catalogosController } from './catalogos.controller';
import { autenticar, autorizarRoles } from '../../middlewares/auth.middleware';
import { validarBody, validarParams } from '../../middlewares/validate.middleware';
import { idParamSchema, presignImagenBodySchema, confirmarImagenBodySchema } from '../../schemas/common.schema';
import {
  crearMarcaSchema,
  actualizarMarcaSchema,
  crearCategoriaSchema,
  actualizarCategoriaSchema,
  crearSucursalSchema,
  actualizarSucursalSchema,
} from '../../schemas/catalogo.schema';
import { ROL_ADMINISTRADOR } from '../../shared/roles';

const router = Router();
const soloAdmin = autorizarRoles(ROL_ADMINISTRADOR);

// Tienda Pública
router.get('/public/tienda', catalogosController.listarTiendaPublica.bind(catalogosController));

// Marcas
router.get('/marca', autenticar, soloAdmin, catalogosController.listarMarcas.bind(catalogosController));
router.post(
  '/marca',
  autenticar,
  soloAdmin,
  validarBody(crearMarcaSchema),
  catalogosController.crearMarca.bind(catalogosController),
);
router.put(
  '/marca/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(actualizarMarcaSchema),
  catalogosController.actualizarMarca.bind(catalogosController),
);
router.delete(
  '/marca/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  catalogosController.eliminarMarca.bind(catalogosController),
);

// Categorías
router.get('/categoria', autenticar, soloAdmin, catalogosController.listarCategorias.bind(catalogosController));
router.post(
  '/categoria',
  autenticar,
  soloAdmin,
  validarBody(crearCategoriaSchema),
  catalogosController.crearCategoria.bind(catalogosController),
);
router.put(
  '/categoria/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(actualizarCategoriaSchema),
  catalogosController.actualizarCategoria.bind(catalogosController),
);
router.delete(
  '/categoria/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  catalogosController.eliminarCategoria.bind(catalogosController),
);

// Sucursales
router.get('/sucursal', autenticar, soloAdmin, catalogosController.listarSucursales.bind(catalogosController));
router.get(
  '/sucursal/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  catalogosController.obtenerSucursal.bind(catalogosController),
);
router.post(
  '/sucursal',
  autenticar,
  soloAdmin,
  validarBody(crearSucursalSchema),
  catalogosController.crearSucursal.bind(catalogosController),
);
router.put(
  '/sucursal/:id',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(actualizarSucursalSchema),
  catalogosController.actualizarSucursal.bind(catalogosController),
);
router.post(
  '/sucursal/:id/presign-logo',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(presignImagenBodySchema),
  catalogosController.presignLogo.bind(catalogosController),
);
router.post(
  '/sucursal/:id/confirmar-logo',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  validarBody(confirmarImagenBodySchema),
  catalogosController.confirmarLogo.bind(catalogosController),
);
router.delete(
  '/sucursal/:id/logo',
  autenticar,
  soloAdmin,
  validarParams(idParamSchema),
  catalogosController.eliminarLogo.bind(catalogosController),
);

// Cargos
router.get('/cargos', autenticar, soloAdmin, catalogosController.listarCargos.bind(catalogosController));

export const catalogosRoutes = router;
