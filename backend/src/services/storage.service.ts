import {
  eliminarObjetoS3,
  esUrlS3,
  extraerKeyS3,
  extensionesComprobante,
  extensionesImagen,
  generarPresignedDownload,
  generarPresignedUpload,
  limpiarNombreArchivo,
  normalizarUrlArchivoPublico,
  PresignedUploadOptions,
  PresignedUploadResult,
  urlPublicaUpload,
  validarKeyEnPrefijo,
  verificarObjetoSubido,
  VerificacionSubida,
  UploadFolder,
} from '../config/s3';

/**
 * =========================================================================
 * Interface Segregation Principle (ISP) - Almacenamiento
 * =========================================================================
 * Contratos pequeños y específicos por responsabilidad:
 * - Subida prefirmada (solo genera URL/KEY; no toca disco)
 * - Confirmación (valida propiedad de la key y metadatos reales en S3)
 * - Descarga temporal (solo para archivos privados como comprobantes)
 * - Limpieza de objetos
 * - Utilidades de validación
 */

export interface IPresignedUploadService {
  generarPresignedUpload(opciones: PresignedUploadOptions): Promise<PresignedUploadResult>;
}

export interface IUploadConfirmationService {
  validarKeyEnPrefijo(folder: UploadFolder, ownerSegments: Array<string | number>, keyOUrl: string): string;
  verificarSubida(
    keyOUrl: string,
    opciones: { mimePermitidos: Set<string> | Map<string, string>; maxBytes?: number },
  ): Promise<VerificacionSubida>;
  urlPublicaUpload(keyOUrl: string): string;
}

export interface IPresignedDownloadService {
  generarPresignedDownload(key: string, nombreArchivo?: string | null, mimeType?: string | null): Promise<string>;
}

export interface IFileDeletionService {
  eliminarArchivo(rutaOKey?: string | null): Promise<void>;
}

export interface IFileMetadataValidator {
  esS3(ruta?: string | null): boolean;
  extraerKey(ruta?: string | null): string | null;
  sanitizarNombre(nombre?: string | null, fallback?: string): string;
  normalizarUrlPublica(ruta?: string | null): string | null;
  esMimePermitidoImagen(mimeType: string): boolean;
  esMimePermitidoComprobante(mimeType: string): boolean;
}

export interface IStorageService
  extends
    IPresignedUploadService,
    IUploadConfirmationService,
    IPresignedDownloadService,
    IFileDeletionService,
    IFileMetadataValidator {}

/**
 * Contrato para drivers de almacenamiento en la nube.
 */
export interface ICloudStorageDriver {
  generarPresignedUpload(opciones: PresignedUploadOptions): Promise<PresignedUploadResult>;
  verificarSubida(
    keyOUrl: string,
    opciones: { mimePermitidos: Set<string> | Map<string, string>; maxBytes?: number },
  ): Promise<VerificacionSubida>;
  generarPresignedDownload(key: string, nombreArchivo?: string | null, mimeType?: string | null): Promise<string>;
  eliminarObjeto(rutaOKey: string): Promise<void>;
}

/**
 * Driver predeterminado para AWS S3 en arquitectura Serverless.
 */
export class S3CloudStorageDriver implements ICloudStorageDriver {
  readonly tipo = 'S3';

  async generarPresignedUpload(opciones: PresignedUploadOptions): Promise<PresignedUploadResult> {
    return generarPresignedUpload(opciones);
  }

  async verificarSubida(
    keyOUrl: string,
    opciones: { mimePermitidos: Set<string> | Map<string, string>; maxBytes?: number },
  ): Promise<VerificacionSubida> {
    return verificarObjetoSubido(keyOUrl, opciones);
  }

  async generarPresignedDownload(
    key: string,
    nombreArchivo?: string | null,
    mimeType?: string | null,
  ): Promise<string> {
    return generarPresignedDownload(key, nombreArchivo, mimeType);
  }

  async eliminarObjeto(rutaOKey: string): Promise<void> {
    return eliminarObjetoS3(rutaOKey);
  }
}

/**
 * StorageService: única responsabilidad de orquestar el almacenamiento de archivos.
 * No escribe ni lee archivos locales en producción.
 */
export class StorageService implements IStorageService {
  constructor(private cloudDriver: ICloudStorageDriver = new S3CloudStorageDriver()) {}

  setCloudDriver(driver: ICloudStorageDriver): this {
    this.cloudDriver = driver;
    return this;
  }

  async generarPresignedUpload(opciones: PresignedUploadOptions): Promise<PresignedUploadResult> {
    return this.cloudDriver.generarPresignedUpload(opciones);
  }

  validarKeyEnPrefijo(folder: UploadFolder, ownerSegments: Array<string | number>, keyOUrl: string): string {
    return validarKeyEnPrefijo(folder, ownerSegments, keyOUrl);
  }

  async verificarSubida(
    keyOUrl: string,
    opciones: { mimePermitidos: Set<string> | Map<string, string>; maxBytes?: number },
  ): Promise<VerificacionSubida> {
    return this.cloudDriver.verificarSubida(keyOUrl, opciones);
  }

  urlPublicaUpload(keyOUrl: string): string {
    return urlPublicaUpload(keyOUrl);
  }

  async generarPresignedDownload(
    key: string,
    nombreArchivo?: string | null,
    mimeType?: string | null,
  ): Promise<string> {
    return this.cloudDriver.generarPresignedDownload(key, nombreArchivo, mimeType);
  }

  async eliminarArchivo(rutaOKey?: string | null): Promise<void> {
    if (!rutaOKey) return;
    await this.cloudDriver.eliminarObjeto(rutaOKey);
  }

  esS3(ruta?: string | null): boolean {
    return esUrlS3(ruta);
  }

  extraerKey(ruta?: string | null): string | null {
    return extraerKeyS3(ruta);
  }

  sanitizarNombre(nombre?: string | null, fallback = 'archivo'): string {
    return limpiarNombreArchivo(nombre, fallback);
  }

  normalizarUrlPublica(ruta?: string | null): string | null {
    return normalizarUrlArchivoPublico(ruta);
  }

  esMimePermitidoImagen(mimeType: string): boolean {
    return extensionesImagen.has(mimeType);
  }

  esMimePermitidoComprobante(mimeType: string): boolean {
    return extensionesComprobante.has(mimeType);
  }
}

export const storageService = new StorageService();
