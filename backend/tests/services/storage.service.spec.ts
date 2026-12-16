import { storageService } from '../../src/services/storage.service';
import * as s3Config from '../../src/config/s3';

describe('StorageService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('generarPresignedUpload delega en s3Config con límites y owner', async () => {
    const mockResult: any = {
      uploadUrl: 'https://s3.test/upload',
      key: 'uploads/productos/1/file.jpg',
      publicUrl: 'https://cdn.test/uploads/productos/1/file.jpg',
      fileName: 'file.jpg',
      expiresIn: 900,
      maxBytes: 10 * 1024 * 1024,
    };
    const spy = jest.spyOn(s3Config, 'generarPresignedUpload').mockResolvedValue(mockResult);

    const opciones = {
      folder: 'productos' as const,
      mimeType: 'image/jpeg',
      contentLength: 1024,
      ownerSegments: [1],
    };
    const result = await storageService.generarPresignedUpload(opciones);

    expect(result).toEqual(mockResult);
    expect(spy).toHaveBeenCalledWith(opciones);
  });

  it('generarPresignedDownload delega en s3Config', async () => {
    jest.spyOn(s3Config, 'generarPresignedDownload').mockResolvedValue('https://s3.test/download');

    const result = await storageService.generarPresignedDownload(
      'comprobantes/1/2/foto.jpg',
      'nombre.jpg',
      'image/jpeg',
    );
    expect(result).toBe('https://s3.test/download');
    expect(s3Config.generarPresignedDownload).toHaveBeenCalledWith(
      'comprobantes/1/2/foto.jpg',
      'nombre.jpg',
      'image/jpeg',
    );
  });

  it('eliminarArchivo delega en el driver S3 sin escribir en disco', async () => {
    const spy = jest.spyOn(s3Config, 'eliminarObjetoS3').mockResolvedValue();
    await storageService.eliminarArchivo('https://bucket.s3.amazonaws.com/uploads/productos/1/test.jpg');
    expect(spy).toHaveBeenCalledWith('https://bucket.s3.amazonaws.com/uploads/productos/1/test.jpg');
  });

  it('eliminarArchivo no falla si ruta es null o undefined', async () => {
    await expect(storageService.eliminarArchivo(null)).resolves.not.toThrow();
  });

  it('validarKeyEnPrefijo exige que la key pertenezca al recurso', () => {
    expect(storageService.validarKeyEnPrefijo('productos', [10], 'uploads/productos/10/foto.jpg')).toBe(
      'uploads/productos/10/foto.jpg',
    );

    expect(() => storageService.validarKeyEnPrefijo('productos', [10], 'uploads/productos/11/foto.jpg')).toThrow(
      'no corresponde al recurso',
    );
    expect(() => storageService.validarKeyEnPrefijo('comprobantes', [1, 2], 'comprobantes/1/3/foto.jpg')).toThrow(
      'no corresponde al recurso',
    );
    expect(() => storageService.validarKeyEnPrefijo('tienda', [1], 'uploads/productos/1/foto.jpg')).toThrow(
      'no corresponde al recurso',
    );
  });

  it('verificarSubida delega en el driver S3', async () => {
    const spy = jest.spyOn(s3Config, 'verificarObjetoSubido').mockResolvedValue({
      key: 'uploads/productos/1/foto.png',
      mimeType: 'image/png',
      sizeBytes: 123,
    });
    const mimes = s3Config.extensionesImagen;
    const result = await storageService.verificarSubida('uploads/productos/1/foto.png', {
      mimePermitidos: mimes,
    });
    expect(result.mimeType).toBe('image/png');
    expect(spy).toHaveBeenCalledWith('uploads/productos/1/foto.png', { mimePermitidos: mimes });
  });

  it('utilidades de metadatos y MIME funcionan sin tocar disco', () => {
    expect(storageService.esS3('productos/foto.jpg')).toBe(true);
    expect(storageService.esS3('/uploads/productos/foto.jpg')).toBe(false);
    expect(storageService.extraerKey('https://cdn.test.example.com/uploads/tienda/1/logo.png')).toBe(
      'uploads/tienda/1/logo.png',
    );
    expect(storageService.sanitizarNombre('Mi Foto.JPG')).toBe('mi-foto.jpg');
    expect(storageService.normalizarUrlPublica('productos/foto.jpg')).toBe(
      'https://cdn.test.example.com/uploads/productos/foto.jpg',
    );
    expect(storageService.esMimePermitidoImagen('image/png')).toBe(true);
    expect(storageService.esMimePermitidoImagen('application/pdf')).toBe(false);
    expect(storageService.esMimePermitidoComprobante('application/pdf')).toBe(true);
    expect(storageService.esMimePermitidoComprobante('application/zip')).toBe(false);
  });
});
