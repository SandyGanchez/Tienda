import { texto, textoNullable, errorFuncional } from '../../utils/formatters';
import {
  toMarcaDto,
  toCategoriaDto,
  toSucursalDto,
  toSucursalPublicaDto,
  type MarcaDto,
  type CategoriaDto,
  type SucursalDto,
  type SucursalPublicaDto,
} from '../../dtos/catalogo.dto';
import { catalogoRepository, ICatalogoRepository, type CargoEntity } from '../../db/repositories/catalogo.repository';
import { sucursalRepository, ISucursalRepository } from '../../db/repositories/sucursal.repository';
import { storageService, IStorageService } from '../../services/storage.service';
import { extensionesImagen } from '../../config/s3';
import { SUCURSAL_POR_DEFECTO } from '../../config/sucursal';

export function validarSucursal(sucursal: Record<string, unknown>): string | null {
  const nombre = texto(sucursal.nombreSuc || sucursal.nombre);
  if (!nombre) return 'El nombre de la sucursal es obligatorio';
  const limites: Record<string, number> = {
    nombreSuc: 100,
    descripcionSuc: 255,
    telefonoSuc: 15,
    correoSuc: 100,
    paginaWebSuc: 100,
    redSocialSuc: 100,
  };
  const mapeados: Record<string, unknown> = {
    nombreSuc: sucursal.nombreSuc || sucursal.nombre,
    descripcionSuc: sucursal.descripcionSuc ?? sucursal.descripcion,
    telefonoSuc: sucursal.telefonoSuc ?? sucursal.telefono,
    correoSuc: sucursal.correoSuc ?? sucursal.correo,
    paginaWebSuc: sucursal.paginaWebSuc ?? sucursal.paginaWeb,
    redSocialSuc: sucursal.redSocialSuc ?? sucursal.redSocial,
  };
  for (const [campo, limite] of Object.entries(limites)) {
    if (texto(mapeados[campo]).length > limite) {
      return `El campo ${campo} no puede superar ${limite} caracteres`;
    }
  }
  const correo = texto(mapeados.correoSuc);
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    return 'El correo no tiene un formato válido';
  }
  const paginaWeb = texto(mapeados.paginaWebSuc);
  if (paginaWeb) {
    try {
      const url = new URL(paginaWeb);
      if (!['http:', 'https:'].includes(url.protocol)) {
        return 'La página web debe usar http o https';
      }
    } catch {
      return 'La página web no es una URL válida';
    }
  }
  return null;
}

export interface ICatalogosService {
  listarMarcas(): Promise<Array<MarcaDto | null>>;
  crearMarca(nombre: unknown, descripcion?: unknown): Promise<MarcaDto | null>;
  actualizarMarca(idMarca: number, nombre: unknown, descripcion?: unknown): Promise<MarcaDto | null>;
  eliminarMarca(idMarca: number): Promise<{ message: string }>;
  listarCategorias(): Promise<Array<CategoriaDto | null>>;
  crearCategoria(nombre: unknown, descripcion?: unknown): Promise<CategoriaDto | null>;
  actualizarCategoria(idCat: number, nombre: unknown, descripcion?: unknown): Promise<CategoriaDto | null>;
  eliminarCategoria(idCat: number): Promise<{ message: string }>;
  obtenerSucursal(idSuc: number): Promise<SucursalDto | null>;
  listarSucursales(): Promise<SucursalDto[]>;
  crearSucursal(body: Record<string, unknown>): Promise<SucursalDto | null>;
  actualizarSucursal(idSuc: number, body: Record<string, unknown>): Promise<SucursalDto | null>;
  presignLogo(
    idSuc: number,
    mimeType: string,
    contentLength: number,
    nombreOriginal?: string,
  ): Promise<Record<string, unknown>>;
  confirmarLogo(idSuc: number, keyOUrl: string): Promise<SucursalDto | null>;
  eliminarLogo(idSuc: number): Promise<SucursalDto | null>;
  listarCargos(): Promise<CargoEntity[]>;
  listarTiendaPublica(): Promise<SucursalPublicaDto[]>;
}

export class CatalogosService implements ICatalogosService {
  constructor(
    private storage: IStorageService = storageService,
    private catalogoRepo: ICatalogoRepository = catalogoRepository,
    private sucursalRepo: ISucursalRepository = sucursalRepository,
  ) {}

  // MARCAS
  async listarMarcas(): Promise<Array<MarcaDto | null>> {
    const marcas = await this.catalogoRepo.listMarcas(SUCURSAL_POR_DEFECTO);
    return marcas.map(toMarcaDto);
  }

  async crearMarca(nombre: unknown, descripcion?: unknown): Promise<MarcaDto | null> {
    const nombreLimpio = texto(nombre);
    if (!nombreLimpio) {
      throw errorFuncional('El nombre de la marca es obligatorio', 400);
    }
    const marca = await this.catalogoRepo.createMarca(
      {
        nombreMarca: nombreLimpio,
        descripMarca: textoNullable(descripcion) || undefined,
      },
      SUCURSAL_POR_DEFECTO,
    );
    return toMarcaDto(marca);
  }

  async actualizarMarca(idMarca: number, nombre: unknown, descripcion?: unknown): Promise<MarcaDto | null> {
    const nombreLimpio = texto(nombre);
    if (!nombreLimpio) {
      throw errorFuncional('El nombre de la marca es obligatorio', 400);
    }
    const marca = await this.catalogoRepo.updateMarca(
      idMarca,
      {
        nombreMarca: nombreLimpio,
        descripMarca: textoNullable(descripcion) || undefined,
      },
      SUCURSAL_POR_DEFECTO,
    );
    return toMarcaDto(marca);
  }

  async eliminarMarca(idMarca: number): Promise<{ message: string }> {
    await this.catalogoRepo.deleteMarca(idMarca, SUCURSAL_POR_DEFECTO);
    return { message: 'Marca eliminada correctamente' };
  }

  // CATEGORÍAS
  async listarCategorias(): Promise<Array<CategoriaDto | null>> {
    const categorias = await this.catalogoRepo.listCategorias(SUCURSAL_POR_DEFECTO);
    return categorias.map(toCategoriaDto);
  }

  async crearCategoria(nombre: unknown, descripcion?: unknown): Promise<CategoriaDto | null> {
    const nombreLimpio = texto(nombre);
    if (!nombreLimpio) {
      throw errorFuncional('El nombre de la categoría es obligatorio', 400);
    }
    const categoria = await this.catalogoRepo.createCategoria(
      {
        nombreCat: nombreLimpio,
        descripCat: textoNullable(descripcion) || undefined,
      },
      SUCURSAL_POR_DEFECTO,
    );
    return toCategoriaDto(categoria);
  }

  async actualizarCategoria(idCat: number, nombre: unknown, descripcion?: unknown): Promise<CategoriaDto | null> {
    const nombreLimpio = texto(nombre);
    if (!nombreLimpio) {
      throw errorFuncional('El nombre de la categoría es obligatorio', 400);
    }
    const categoria = await this.catalogoRepo.updateCategoria(
      idCat,
      {
        nombreCat: nombreLimpio,
        descripCat: textoNullable(descripcion) || undefined,
      },
      SUCURSAL_POR_DEFECTO,
    );
    return toCategoriaDto(categoria);
  }

  async eliminarCategoria(idCat: number): Promise<{ message: string }> {
    await this.catalogoRepo.deleteCategoria(idCat, SUCURSAL_POR_DEFECTO);
    return { message: 'Categoría eliminada correctamente' };
  }

  // SUCURSALES
  async obtenerSucursal(idSuc: number): Promise<SucursalDto | null> {
    const s = await this.sucursalRepo.getById(idSuc);
    return toSucursalDto(s);
  }

  async listarSucursales(): Promise<SucursalDto[]> {
    const s = await this.sucursalRepo.getById(SUCURSAL_POR_DEFECTO);
    const dto = toSucursalDto(s);
    return dto ? [dto] : [];
  }

  async crearSucursal(body: Record<string, unknown>): Promise<SucursalDto | null> {
    const errorValidacion = validarSucursal(body);
    if (errorValidacion) {
      throw errorFuncional(errorValidacion, 400);
    }
    const datosNormalizados = {
      nombreSuc: texto(body.nombreSuc || body.nombre),
      descripcionSuc: textoNullable(body.descripcionSuc ?? body.descripcion),
      telefonoSuc: textoNullable(body.telefonoSuc ?? body.telefono),
      correoSuc: textoNullable(body.correoSuc ?? body.correo),
      paginaWebSuc: textoNullable(body.paginaWebSuc ?? body.paginaWeb),
      redSocialSuc: textoNullable(body.redSocialSuc ?? body.redSocial),
    };
    const creada = await this.sucursalRepo.create(datosNormalizados);
    return toSucursalDto(creada);
  }

  async actualizarSucursal(idSuc: number, body: Record<string, unknown>): Promise<SucursalDto | null> {
    const errorValidacion = validarSucursal(body);
    if (errorValidacion) {
      throw errorFuncional(errorValidacion, 400);
    }
    const datosNormalizados = {
      nombreSuc: texto(body.nombreSuc || body.nombre),
      descripcionSuc: textoNullable(body.descripcionSuc ?? body.descripcion),
      telefonoSuc: textoNullable(body.telefonoSuc ?? body.telefono),
      correoSuc: textoNullable(body.correoSuc ?? body.correo),
      paginaWebSuc: textoNullable(body.paginaWebSuc ?? body.paginaWeb),
      redSocialSuc: textoNullable(body.redSocialSuc ?? body.redSocial),
    };
    await this.sucursalRepo.update(idSuc, datosNormalizados);
    return await this.obtenerSucursal(idSuc);
  }

  async presignLogo(
    idSuc: number,
    mimeType: string,
    contentLength: number,
    nombreOriginal?: string,
  ): Promise<Record<string, unknown>> {
    const sucursal = await this.obtenerSucursal(idSuc);
    if (!sucursal) {
      throw errorFuncional('Sucursal no encontrada', 404);
    }
    const mime = texto(mimeType).toLowerCase();
    if (!this.storage.esMimePermitidoImagen(mime)) {
      throw errorFuncional('Solo se permiten imágenes JPEG, PNG o WEBP', 400);
    }
    const presigned = await this.storage.generarPresignedUpload({
      folder: 'tienda',
      mimeType: mime,
      contentLength: Number(contentLength),
      ownerSegments: [idSuc],
      nombreArchivoOriginal: nombreOriginal || undefined,
    });
    return { ...presigned, idSuc };
  }

  async confirmarLogo(idSuc: number, keyOUrl: string): Promise<SucursalDto | null> {
    const anterior = await this.obtenerSucursal(idSuc);
    if (!anterior) {
      throw errorFuncional('Sucursal no encontrada', 404);
    }

    const key = this.storage.validarKeyEnPrefijo('tienda', [idSuc], keyOUrl);
    await this.storage.verificarSubida(key, { mimePermitidos: extensionesImagen });
    const rutaFinal = this.storage.urlPublicaUpload(key);

    await this.sucursalRepo.updateLogo(idSuc, rutaFinal);

    if (anterior.logo && anterior.logo !== rutaFinal) {
      await this.storage.eliminarArchivo(anterior.logo);
    }

    return await this.obtenerSucursal(idSuc);
  }

  async eliminarLogo(idSuc: number): Promise<SucursalDto | null> {
    const anterior = await this.obtenerSucursal(idSuc);
    if (!anterior) {
      throw errorFuncional('Sucursal no encontrada', 404);
    }
    await this.sucursalRepo.updateLogo(idSuc, null);
    if (anterior.logo) {
      await this.storage.eliminarArchivo(anterior.logo);
    }
    return await this.obtenerSucursal(idSuc);
  }

  // CARGOS
  async listarCargos(): Promise<CargoEntity[]> {
    return await this.catalogoRepo.listCargos(SUCURSAL_POR_DEFECTO);
  }

  // TIENDA PÚBLICA
  async listarTiendaPublica(): Promise<SucursalPublicaDto[]> {
    const sucursales = await this.sucursalRepo.getPublic(SUCURSAL_POR_DEFECTO);
    return sucursales.map(toSucursalPublicaDto).filter((s): s is SucursalPublicaDto => s !== null);
  }
}

export const catalogosService = new CatalogosService();
