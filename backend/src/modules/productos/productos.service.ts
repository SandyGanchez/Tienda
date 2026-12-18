import { idValido, texto, textoNullable, errorFuncional } from '../../utils/formatters';
import { esErrorAplicacion } from '../../errors/app-error';
import type { PresignedUploadResult } from '../../config/s3';
import {
  toProductoDto,
  toProductoListDto,
  type ProductoDto,
  type ProductoListDto,
  type ProductoDtoInput,
} from '../../dtos/producto.dto';
import { toCategoriaDto, type CategoriaDto } from '../../dtos/catalogo.dto';
import {
  productoRepository,
  IProductoRepository,
  type ProductoEntity,
} from '../../db/repositories/producto.repository';
import { MAX_PAGINAS_DEFENSIVO } from '../../db/base.repository';
import { catalogoRepository, ICatalogoRepository } from '../../db/repositories/catalogo.repository';
import { pedidoRepository, IPedidoRepository } from '../../db/repositories/pedido.repository';
import { mermaRepository, IMermaRepository } from '../../db/repositories/merma.repository';
import { ventaRepository, IVentaRepository } from '../../db/repositories/venta.repository';
import { storageService, IStorageService } from '../../services/storage.service';
import { extensionesImagen } from '../../config/s3';
import { SUCURSAL_POR_DEFECTO } from '../../config/sucursal';
import {
  CompositeProductLookupProvider,
  defaultProductLookupProvider,
  type ExternalProductResult,
} from './product-lookup.provider';

export function validarProducto(producto: Record<string, unknown>): string | null {
  if (!texto(producto.nombre)) return 'El nombre del producto es obligatorio';
  const precio = producto.precio !== undefined ? producto.precio : producto.precioVenta;
  if (!Number.isFinite(Number(precio)) || Number(precio) < 0) {
    return 'El precio de venta debe ser un número mayor o igual a cero';
  }
  if (!Number.isInteger(Number(producto.existencia)) || Number(producto.existencia) < 0) {
    return 'La existencia debe ser un entero mayor o igual a cero';
  }
  if (
    producto.costo !== null &&
    producto.costo !== undefined &&
    producto.costo !== '' &&
    (!Number.isFinite(Number(producto.costo)) || Number(producto.costo) < 0)
  ) {
    return 'El costo debe ser un número mayor o igual a cero';
  }
  if (
    producto.stockMinimo !== null &&
    producto.stockMinimo !== undefined &&
    producto.stockMinimo !== '' &&
    (!Number.isInteger(Number(producto.stockMinimo)) || Number(producto.stockMinimo) < 0)
  ) {
    return 'El stock mínimo debe ser un entero mayor o igual a cero';
  }
  if (!idValido(producto.idMarca)) return 'Selecciona una marca válida';
  if (!idValido(producto.idCat)) return 'Selecciona una categoría válida';
  return null;
}

/**
 * =========================================================================
 * Interface Segregation Principle (ISP) - Catálogo de Productos
 * =========================================================================
 * - IProductoPublicService: Operaciones públicas para tienda/ecommerce
 * - IProductoAdminService: Operaciones de administración y gestión de inventario
 * - IProductoPosService: Operaciones de búsqueda por código y caja
 */
export const CATALOGO_PUBLICO_LIMITE_DEFECTO = 16;
export const CATALOGO_PUBLICO_LIMITE_MAX = 50;

export function normalizarTextoBusqueda(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-MX')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface OpcionesCatalogoPublico {
  limit?: number;
  cursor?: string | null;
  q?: string | null;
  idCat?: number | null;
  idMarca?: number | null;
}

export interface PaginaCatalogoPublico {
  items: Array<ProductoListDto | null>;
  nextCursor: string | null;
  hasMore: boolean;
  categorias: Array<CategoriaDto | null>;
}

type ProductoCatalogoEnriquecido = ProductoEntity & {
  nombreMarca: string | null;
  nombreCat: string | null;
};

export interface IProductoPublicService {
  listarPublico(): Promise<Array<ProductoListDto | null>>;
  listarPublicoPaginado(opciones?: OpcionesCatalogoPublico): Promise<PaginaCatalogoPublico>;
  consultarExterno(codigo: string): Promise<ExternalProductResult>;
}

export interface IProductoAdminService {
  listarAdmin(): Promise<Array<ProductoListDto | null>>;
  crear(body: Record<string, unknown>): Promise<ProductoDto | null>;
  actualizar(idPro: number, body: Record<string, unknown>): Promise<ProductoDto | null>;
  eliminar(idPro: number): Promise<{ message: string }>;
}

export interface IProductoPosService {
  listarPos(): Promise<Array<ProductoListDto | null>>;
  buscarPorQR(codigoQR: string): Promise<ProductoDto | null>;
  obtenerProducto(idPro: number): Promise<ProductoDto | null>;
}

export interface IProductosService extends IProductoPublicService, IProductoAdminService, IProductoPosService {
  presignImagen(idPro: number, mimeType: string, contentLength: number): Promise<PresignedUploadResult>;
  confirmarImagen(idPro: number, keyOUrl: string): Promise<ProductoDto | null>;
}

export class ProductosService implements IProductosService {
  constructor(
    private lookupProvider: CompositeProductLookupProvider = defaultProductLookupProvider,
    private repo: IProductoRepository = productoRepository,
    private storage: IStorageService = storageService,
    private catalogos: ICatalogoRepository = catalogoRepository,
    private pedidos: IPedidoRepository = pedidoRepository,
    private mermas: IMermaRepository = mermaRepository,
    private ventas: IVentaRepository = ventaRepository,
  ) {}

  async obtenerProducto(idPro: number): Promise<ProductoDto | null> {
    const p = await this.repo.getProductoById(idPro, SUCURSAL_POR_DEFECTO);
    if (!p) return null;
    let nombreMarca: string | null = null;
    let nombreCat: string | null = null;
    if (p.idMarca) {
      const m = await this.catalogos.getMarcaById(p.idMarca, SUCURSAL_POR_DEFECTO);
      nombreMarca = m?.nombreMarca || null;
    }
    if (p.idCat) {
      const c = await this.catalogos.getCategoriaById(p.idCat, SUCURSAL_POR_DEFECTO);
      nombreCat = c?.nombreCat || null;
    }
    return toProductoDto({ ...p, nombreMarca, nombreCat } satisfies ProductoDtoInput);
  }

  async validarCatalogosProducto(_producto: Record<string, unknown>): Promise<string | null> {
    return null;
  }

  async codigoEnUso(codigoQR: unknown, idPro = 0): Promise<boolean> {
    const codigo = texto(codigoQR);
    if (!codigo) return false;
    const existente = await this.repo.findByCodigoQR(codigo);
    return Boolean(existente && existente.idPro !== Number(idPro));
  }

  async listarAdmin(): Promise<Array<ProductoListDto | null>> {
    const [prods, marcas, cats] = await Promise.all([
      this.repo.listProductos(SUCURSAL_POR_DEFECTO),
      this.catalogos.listMarcas(SUCURSAL_POR_DEFECTO),
      this.catalogos.listCategorias(SUCURSAL_POR_DEFECTO),
    ]);
    const marcasMap = new Map(marcas.map((m) => [m.idMarca, m.nombreMarca]));
    const catsMap = new Map(cats.map((c) => [c.idCat, c.nombreCat]));
    return prods.map((p) =>
      toProductoListDto({
        ...p,
        nombreMarca: p.idMarca ? marcasMap.get(p.idMarca) : null,
        nombreCat: p.idCat ? catsMap.get(p.idCat) : null,
      }),
    );
  }

  async listarPos(): Promise<Array<ProductoListDto | null>> {
    const [prods, marcas, cats] = await Promise.all([
      this.repo.listProductos(SUCURSAL_POR_DEFECTO, { soloActivos: true }),
      this.catalogos.listMarcas(SUCURSAL_POR_DEFECTO),
      this.catalogos.listCategorias(SUCURSAL_POR_DEFECTO),
    ]);
    const marcasMap = new Map(marcas.map((m) => [m.idMarca, m.nombreMarca]));
    const catsMap = new Map(cats.map((c) => [c.idCat, c.nombreCat]));
    return prods.map((p) =>
      toProductoListDto({
        ...p,
        nombreMarca: p.idMarca ? marcasMap.get(p.idMarca) : null,
        nombreCat: p.idCat ? catsMap.get(p.idCat) : null,
      }),
    );
  }

  async listarPublico(): Promise<Array<ProductoListDto | null>> {
    const prods = await this.repo.listProductos(SUCURSAL_POR_DEFECTO, { soloActivos: true });
    return prods.map((p) => toProductoListDto(p));
  }

  async listarPublicoPaginado(opciones: OpcionesCatalogoPublico = {}): Promise<PaginaCatalogoPublico> {
    const limite = opciones.limit ?? CATALOGO_PUBLICO_LIMITE_DEFECTO;
    if (!Number.isInteger(limite) || limite < 1 || limite > CATALOGO_PUBLICO_LIMITE_MAX) {
      throw errorFuncional(`El límite de productos debe ser un entero entre 1 y ${CATALOGO_PUBLICO_LIMITE_MAX}`, 400);
    }

    const termino = normalizarTextoBusqueda(opciones.q || '');
    const idCat = opciones.idCat && opciones.idCat > 0 ? opciones.idCat : null;
    const idMarca = opciones.idMarca && opciones.idMarca > 0 ? opciones.idMarca : null;
    const esPrimeraPagina = !opciones.cursor?.trim();

    const [marcas, categorias] = await Promise.all([
      this.catalogos.listMarcas(SUCURSAL_POR_DEFECTO, { soloActivas: true }),
      this.catalogos.listCategorias(SUCURSAL_POR_DEFECTO, { soloActivas: true }),
    ]);
    const marcasMap = new Map(marcas.map((m) => [String(m.idMarca), m.nombreMarca]));
    const categoriasMap = new Map(categorias.map((c) => [String(c.idCat), c.nombreCat]));

    const items: ProductoCatalogoEnriquecido[] = [];
    let cursor = opciones.cursor?.trim() || null;
    let nextCursor: string | null = null;
    let hasMore = false;
    let paginas = 0;

    while (items.length < limite) {
      paginas += 1;
      if (paginas > MAX_PAGINAS_DEFENSIVO) {
        throw errorFuncional('La consulta del catálogo excede el límite defensivo de páginas', 500);
      }

      const pagina = await this.repo.listProductosPage(SUCURSAL_POR_DEFECTO, {
        limit: limite - items.length,
        cursor,
        soloActivos: true,
        idCat: idCat ?? undefined,
        idMarca: idMarca ?? undefined,
      });

      for (const producto of pagina.items) {
        const enriquecido: ProductoCatalogoEnriquecido = {
          ...producto,
          nombreMarca:
            (producto.idMarca ? marcasMap.get(String(producto.idMarca)) : null) ?? producto.marcaNombre ?? null,
          nombreCat:
            (producto.idCat ? categoriasMap.get(String(producto.idCat)) : null) ?? producto.categoriaNombre ?? null,
        };
        if (enriquecido.activoPro === false) continue;
        if (idCat !== null && Number(enriquecido.idCat) !== idCat) continue;
        if (idMarca !== null && Number(enriquecido.idMarca) !== idMarca) continue;
        if (termino && !this.coincideBusquedaCatalogo(enriquecido, termino)) continue;

        items.push(enriquecido);
        if (items.length >= limite) break;
      }

      nextCursor = pagina.nextCursor;
      hasMore = pagina.hasMore;
      if (items.length >= limite) break;
      if (!pagina.hasMore || !pagina.nextCursor) {
        nextCursor = null;
        hasMore = false;
        break;
      }
      cursor = pagina.nextCursor;
    }

    return {
      items: items.map((producto) => toProductoListDto(producto)),
      nextCursor: hasMore ? nextCursor : null,
      hasMore: Boolean(hasMore && nextCursor),
      // Las categorías solo viajan en la primera página; el cliente las conserva al paginar.
      categorias: esPrimeraPagina ? categorias.map((categoria) => toCategoriaDto(categoria)) : [],
    };
  }

  private coincideBusquedaCatalogo(producto: ProductoCatalogoEnriquecido, termino: string): boolean {
    if (!termino) return true;
    const texto = [
      producto.nombrePro,
      producto.nombreMarca,
      producto.nombreCat,
      producto.marcaNombre,
      producto.categoriaNombre,
    ]
      .filter((valor): valor is string => typeof valor === 'string' && valor.length > 0)
      .map((valor) => normalizarTextoBusqueda(valor))
      .join(' ');
    return termino.split(' ').every((token) => texto.includes(token));
  }

  async buscarPorQR(codigoQR: string): Promise<ProductoDto | null> {
    const p = await this.repo.findByCodigoQR(codigoQR);
    if (!p) return null;
    return toProductoDto(p);
  }

  async consultarExterno(codigo: string): Promise<ExternalProductResult> {
    const resultado = await this.lookupProvider.consultar(codigo);
    return resultado ?? { encontrado: false, codigoQR: codigo };
  }

  async crear(body: Record<string, unknown>): Promise<ProductoDto | null> {
    const errorValidacion = validarProducto(body);
    if (errorValidacion) {
      throw errorFuncional(errorValidacion, 400);
    }

    const errorCatalogos = await this.validarCatalogosProducto(body);
    if (errorCatalogos) {
      throw errorFuncional(errorCatalogos, 400);
    }

    if (await this.codigoEnUso(body.codigoQR)) {
      throw errorFuncional('El código de barras ya pertenece a otro producto', 409);
    }

    const idMarca = idValido(body.idMarca);
    const idCat = idValido(body.idCat);
    const nuevo = await this.repo.createProducto({
      idSuc: SUCURSAL_POR_DEFECTO,
      nombrePro: texto(body.nombre),
      precioVentaPro: Number(body.precio !== undefined ? body.precio : body.precioVenta),
      costoPro: body.costo !== null && body.costo !== undefined && body.costo !== '' ? Number(body.costo) : 0,
      existenciaPro: Number(body.existencia),
      stockMinimoPro: body.stockMinimo ? Number(body.stockMinimo) : 1,
      tamanoPro: textoNullable(body.tamano),
      presentacionPro: textoNullable(body.presentacion),
      tipoPro: textoNullable(body.tipo),
      codigoQR: textoNullable(body.codigoQR),
      skuPro: textoNullable(body.sku),
      imagenPro: textoNullable(body.imagen),
      idMarca: idMarca || null,
      idCat: idCat || null,
      activoPro: true,
    });
    return await this.obtenerProducto(nuevo.idPro);
  }

  async actualizar(idPro: number, body: Record<string, unknown>): Promise<ProductoDto | null> {
    const errorValidacion = validarProducto(body);
    if (errorValidacion) {
      throw errorFuncional(errorValidacion, 400);
    }

    const productoExistente = await this.obtenerProducto(idPro);
    if (!productoExistente) {
      throw errorFuncional('Producto no encontrado', 404);
    }

    const errorCatalogos = await this.validarCatalogosProducto(body);
    if (errorCatalogos) {
      throw errorFuncional(errorCatalogos, 400);
    }

    if (await this.codigoEnUso(body.codigoQR, idPro)) {
      throw errorFuncional('El código de barras ya pertenece a otro producto', 409);
    }

    // Preserve existing image if body.imagen is undefined (not sent)
    const imagenPro = body.imagen !== undefined ? textoNullable(body.imagen) : productoExistente.imagen || null;
    const idMarca =
      body.idMarca !== undefined
        ? body.idMarca
          ? Number(idValido(body.idMarca))
          : null
        : productoExistente.idMarca
          ? Number(idValido(productoExistente.idMarca))
          : null;
    const idCat =
      body.idCat !== undefined
        ? body.idCat
          ? Number(idValido(body.idCat))
          : null
        : productoExistente.idCat
          ? Number(idValido(productoExistente.idCat))
          : null;

    await this.repo.updateProducto(
      idPro,
      {
        nombrePro: texto(body.nombre),
        precioVentaPro: Number(body.precio !== undefined ? body.precio : body.precioVenta),
        costoPro: body.costo !== null && body.costo !== undefined && body.costo !== '' ? Number(body.costo) : 0,
        existenciaPro: Number(body.existencia),
        stockMinimoPro: body.stockMinimo ? Number(body.stockMinimo) : 1,
        tamanoPro: textoNullable(body.tamano),
        presentacionPro: textoNullable(body.presentacion),
        tipoPro: textoNullable(body.tipo),
        codigoQR: textoNullable(body.codigoQR),
        skuPro: textoNullable(body.sku),
        imagenPro,
        ...(body.activo !== undefined ? { activoPro: Boolean(body.activo) } : {}),
        idMarca,
        idCat,
      },
      SUCURSAL_POR_DEFECTO,
    );
    return await this.obtenerProducto(idPro);
  }

  async presignImagen(idPro: number, mimeType: string, contentLength: number): Promise<PresignedUploadResult> {
    const producto = await this.obtenerProducto(idPro);
    if (!producto) {
      throw errorFuncional('Producto no encontrado', 404);
    }
    const mime = texto(mimeType).toLowerCase();
    if (!this.storage.esMimePermitidoImagen(mime)) {
      throw errorFuncional('MIME type no permitido para imagen (JPG, PNG, WEBP).', 400);
    }
    return await this.storage.generarPresignedUpload({
      folder: 'productos',
      mimeType: mime,
      contentLength: Number(contentLength),
      ownerSegments: [idPro],
      nombreArchivoOriginal: producto.nombre || 'producto',
    });
  }

  async confirmarImagen(idPro: number, keyOUrl: string): Promise<ProductoDto | null> {
    const anterior = await this.obtenerProducto(idPro);
    if (!anterior) {
      throw errorFuncional('Producto no encontrado', 404);
    }

    const key = this.storage.validarKeyEnPrefijo('productos', [idPro], keyOUrl);
    await this.storage.verificarSubida(key, { mimePermitidos: extensionesImagen });
    const rutaFinal = this.storage.urlPublicaUpload(key);

    await this.repo.updateProducto(idPro, { imagenPro: rutaFinal }, SUCURSAL_POR_DEFECTO);

    if (anterior.imagen && anterior.imagen !== rutaFinal) {
      await this.storage.eliminarArchivo(anterior.imagen);
    }

    return await this.obtenerProducto(idPro);
  }

  async eliminar(idPro: number): Promise<{ message: string }> {
    const producto = await this.obtenerProducto(idPro);
    if (!producto) {
      throw errorFuncional('Producto no encontrado', 404);
    }

    // ON DELETE RESTRICT: Verificar existencias
    const existencia = Number(producto.existencia ?? 0);
    if (existencia > 0) {
      throw errorFuncional(
        `Este producto tiene ${existencia} existencias en inventario y no puede eliminarse. Para mantener la auditoría, desactívelo o ajuste su stock a cero.`,
        409,
      );
    }

    // ON DELETE RESTRICT: Verificar si tiene mermas asociadas
    try {
      const mermas = await this.mermas.listMermas(SUCURSAL_POR_DEFECTO);
      if (mermas.some((m) => m.idPro === idPro)) {
        throw errorFuncional(
          'Este producto tiene registros de merma o auditoría asociados y no puede eliminarse. Desactívelo para ocultarlo del catálogo.',
          409,
        );
      }
    } catch (e: unknown) {
      if (esErrorAplicacion(e) && e.status === 409) throw e;
    }

    // ON DELETE RESTRICT: Verificar si tiene ventas asociadas
    try {
      const ventas = await this.ventas.listVentas(SUCURSAL_POR_DEFECTO);
      if (ventas.some((v) => v.detalles?.some((d) => d.idPro === idPro))) {
        throw errorFuncional(
          'Este producto tiene ventas asociadas y no puede eliminarse para preservar el historial fiscal y de auditoría. Desactívelo para ocultarlo.',
          409,
        );
      }
    } catch (e: unknown) {
      if (esErrorAplicacion(e) && e.status === 409) throw e;
    }

    // ON DELETE RESTRICT: Verificar si tiene pedidos online asociados
    try {
      const pedidos = await this.pedidos.listPedidosAdmin(SUCURSAL_POR_DEFECTO);
      if (pedidos.some((p) => p.detalles?.some((d) => d.idPro === idPro))) {
        throw errorFuncional(
          'Este producto tiene pedidos en línea asociados y no puede eliminarse. Desactívelo para ocultarlo del catálogo.',
          409,
        );
      }
    } catch (e: unknown) {
      if (esErrorAplicacion(e) && e.status === 409) throw e;
    }

    if (producto.imagen) {
      await this.storage.eliminarArchivo(producto.imagen);
    }
    await this.repo.deleteProducto(idPro, SUCURSAL_POR_DEFECTO);
    return { message: 'Producto eliminado correctamente' };
  }
}

export const productosService = new ProductosService();
export type { ProductoEntity };
