import { ICloudStorageDriver, StorageService } from '../../src/services/storage.service';
import { PresignedUploadOptions, PresignedUploadResult, VerificacionSubida } from '../../src/config/s3';

class MemoryStorageDriver implements ICloudStorageDriver {
  public files = new Set<string>();
  public deleted: string[] = [];

  async generarPresignedUpload(opciones: PresignedUploadOptions): Promise<PresignedUploadResult> {
    const key = `${opciones.folder}/test.png`;
    return {
      uploadUrl: `memory://upload/${key}`,
      key,
      publicUrl: `memory://${key}`,
      fileName: 'test.png',
      expiresIn: 900,
      maxBytes: 10 * 1024 * 1024,
    };
  }

  async verificarSubida(keyOUrl: string): Promise<VerificacionSubida> {
    if (!this.files.has(keyOUrl)) throw new Error('No existe en memoria');
    return { key: keyOUrl, mimeType: 'image/png', sizeBytes: 10 };
  }

  async generarPresignedDownload(key: string): Promise<string> {
    return `memory://download/${key}`;
  }

  async eliminarObjeto(rutaOKey: string): Promise<void> {
    this.files.delete(rutaOKey);
    this.deleted.push(rutaOKey);
  }
}

describe('StorageService sustitución de drivers (LSP/DIP)', () => {
  it('cualquier implementación de ICloudStorageDriver es sustituible en StorageService', async () => {
    const memDriver = new MemoryStorageDriver();
    memDriver.files.add('memory://test-file.png');
    const service = new StorageService(memDriver);

    const upload = await service.generarPresignedUpload({
      folder: 'productos',
      mimeType: 'image/png',
      contentLength: 10,
      ownerSegments: [1],
      nombreArchivoOriginal: 'test.png',
    });

    expect(upload.uploadUrl).toBe('memory://upload/productos/test.png');
    expect(upload.key).toBe('productos/test.png');
    memDriver.files.add(upload.key);
    expect((await service.verificarSubida(upload.key, { mimePermitidos: new Set(['image/png']) })).sizeBytes).toBe(10);

    await service.eliminarArchivo('memory://test-file.png');
    expect(memDriver.files.has('memory://test-file.png')).toBe(false);
    expect(memDriver.deleted).toContain('memory://test-file.png');
  });

  it('setCloudDriver permite inyectar un driver personalizado', async () => {
    const service = new StorageService();
    const driver = new MemoryStorageDriver();
    service.setCloudDriver(driver);

    const down = await service.generarPresignedDownload('comprobantes/1/2/doc.pdf');
    expect(down).toBe('memory://download/comprobantes/1/2/doc.pdf');
  });
});
