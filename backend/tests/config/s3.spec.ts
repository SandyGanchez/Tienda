import {
  eliminarObjetoS3,
  esUrlS3,
  extraerKeyS3,
  generarPresignedDownload,
  generarPresignedUpload,
  limpiarNombreArchivo,
  normalizarUrlArchivoPublico,
  s3Client,
  urlPublicaUpload,
  verificarObjetoSubido,
} from '../../src/config/s3';
import { HeadObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn().mockResolvedValue('https://s3.amazonaws.com/mock-signed-url'),
}));

const getSignedUrlMock = getSignedUrl as jest.Mock;

describe('S3 Configuration & Helper Utilities', () => {
  beforeEach(() => {
    getSignedUrlMock.mockClear();
    getSignedUrlMock.mockResolvedValue('https://s3.amazonaws.com/mock-signed-url');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('esUrlS3 / extraerKeyS3', () => {
    it('detecta keys S3/CloudFront válidas y extrae la key', () => {
      expect(extraerKeyS3('https://mi-bucket.s3.us-east-1.amazonaws.com/productos/foto.jpg?x=1')).toBe(
        'productos/foto.jpg',
      );
      expect(extraerKeyS3('s3://mi-bucket/tienda/logo.png')).toBe('tienda/logo.png');
      expect(extraerKeyS3('productos/123-arroz.webp')).toBe('productos/123-arroz.webp');
      expect(extraerKeyS3('comprobantes/abc.pdf')).toBe('comprobantes/abc.pdf');
      expect(extraerKeyS3('tienda/logo.png')).toBe('tienda/logo.png');
      expect(extraerKeyS3('uploads/productos/1/foto.jpg')).toBe('uploads/productos/1/foto.jpg');
      expect(extraerKeyS3('https://cdn.test.example.com/uploads/productos/1/foto.jpg')).toBe(
        'uploads/productos/1/foto.jpg',
      );
      expect(esUrlS3('https://cdn.test.example.com/uploads/tienda/1/logo.png')).toBe(true);
    });

    it('rechaza rutas locales, nulas y path traversal', () => {
      expect(esUrlS3('/uploads/productos/foto.jpg')).toBe(false);
      expect(esUrlS3('/uploads/local.jpg')).toBe(false);
      expect(extraerKeyS3('productos/../comprobantes/robado.pdf')).toBeNull();
      expect(
        extraerKeyS3('https://mi-bucket.s3.us-east-1.amazonaws.com/productos/%2e%2e/comprobantes/x.pdf'),
      ).toBeNull();
      expect(extraerKeyS3(null)).toBeNull();
      expect(extraerKeyS3('')).toBeNull();
      expect(extraerKeyS3(123 as any)).toBeNull();
    });
  });

  describe('normalizarUrlArchivoPublico / urlPublicaUpload', () => {
    it('normaliza URLs legacy de S3 y keys relativas hacia el CDN de uploads', () => {
      expect(
        normalizarUrlArchivoPublico('https://tienda-donapaty-uploads.s3.us-east-1.amazonaws.com/productos/foto.jpg'),
      ).toBe('https://cdn.test.example.com/uploads/productos/foto.jpg');
      expect(normalizarUrlArchivoPublico('productos/foto.jpg')).toBe(
        'https://cdn.test.example.com/uploads/productos/foto.jpg',
      );
      expect(normalizarUrlArchivoPublico('/uploads/tienda/logo.png')).toBe(
        'https://cdn.test.example.com/uploads/tienda/logo.png',
      );
      expect(normalizarUrlArchivoPublico('uploads/productos/1/foto.webp')).toBe(
        'https://cdn.test.example.com/uploads/productos/1/foto.webp',
      );
    });

    it('nunca devuelve URL pública para comprobantes y conserva URLs externas', () => {
      expect(normalizarUrlArchivoPublico('comprobantes/privado.pdf')).toBeNull();
      expect(
        normalizarUrlArchivoPublico('https://tienda-donapaty-uploads.s3.us-east-1.amazonaws.com/comprobantes/x.pdf'),
      ).toBeNull();
      expect(normalizarUrlArchivoPublico('https://images.openfoodfacts.org/producto.jpg')).toBe(
        'https://images.openfoodfacts.org/producto.jpg',
      );
      expect(() => urlPublicaUpload('comprobantes/privado.pdf')).toThrow('archivo público');
    });
  });

  describe('limpiarNombreArchivo', () => {
    it('normaliza nombres eliminando acentos y caracteres especiales', () => {
      expect(limpiarNombreArchivo('Foto de Café & Azúcar!.PNG')).toBe('foto-de-cafe-azucar.png');
      expect(limpiarNombreArchivo('comprobante___bbva...pdf')).toBe('comprobante_bbva.pdf');
      expect(limpiarNombreArchivo(null, 'fallback-default')).toBe('fallback-default');
      expect(limpiarNombreArchivo('---')).toBe('archivo');
      expect(limpiarNombreArchivo(123 as any)).toBe('archivo');
    });
  });

  describe('generarPresignedUpload con límites de tamaño/MIME y prefijo por recurso', () => {
    it('firma Content-Type y Content-Length y devuelve publicUrl solo para archivos públicos', async () => {
      const result = await generarPresignedUpload({
        folder: 'productos',
        mimeType: 'image/jpeg',
        contentLength: 1234,
        ownerSegments: [10],
        nombreArchivoOriginal: 'Galletas Chocochips.jpg',
      });

      expect(result.uploadUrl).toBe('https://s3.amazonaws.com/mock-signed-url');
      expect(result.key).toMatch(/^uploads\/productos\/10\/[0-9a-f-]+-galletas-chocochips\.jpg$/);
      expect(result.publicUrl).toBe(`https://cdn.test.example.com/${result.key}`);
      expect(result.expiresIn).toBe(900);
      expect(result.maxBytes).toBe(10 * 1024 * 1024);

      const command = getSignedUrlMock.mock.calls[0][1];
      expect(command.input).toMatchObject({
        Bucket: 'tienda-test-bucket',
        Key: result.key,
        ContentType: 'image/jpeg',
        ContentLength: 1234,
      });
      const options = getSignedUrlMock.mock.calls[0][2];
      expect(options.expiresIn).toBe(900);
      expect(options.signableHeaders.has('content-type')).toBe(true);
      expect(options.signableHeaders.has('content-length')).toBe(true);
    });

    it('genera comprobante privado bajo comprobantes/{cliente}/{pedido} sin publicUrl', async () => {
      const result = await generarPresignedUpload({
        folder: 'comprobantes',
        mimeType: 'application/pdf',
        contentLength: 500,
        ownerSegments: [5, 42],
        nombreArchivoOriginal: 'recibo.pdf',
      });
      expect(result.key).toMatch(/^comprobantes\/5\/42\/[0-9a-f-]+-recibo\.pdf$/);
      expect('publicUrl' in result).toBe(false);
    });

    it('rechaza MIME no permitido, tamaño inválido y ownerSegments inseguros', async () => {
      await expect(
        generarPresignedUpload({
          folder: 'productos',
          mimeType: 'application/pdf',
          contentLength: 100,
          ownerSegments: [1],
        }),
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        generarPresignedUpload({
          folder: 'productos',
          mimeType: 'image/png',
          contentLength: 0,
          ownerSegments: [1],
        }),
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        generarPresignedUpload({
          folder: 'productos',
          mimeType: 'image/png',
          contentLength: 10 * 1024 * 1024 + 1,
          ownerSegments: [1],
        }),
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        generarPresignedUpload({
          folder: 'productos',
          mimeType: 'image/png',
          contentLength: 100,
          ownerSegments: ['../otro'],
        }),
      ).rejects.toMatchObject({ status: 400 });

      expect(getSignedUrlMock).not.toHaveBeenCalled();
    });
  });

  describe('verificarObjetoSubido (HeadObject)', () => {
    it('acepta objeto existente con MIME y tamaño permitidos', async () => {
      const sendSpy = jest.spyOn(s3Client, 'send') as unknown as jest.Mock;
      sendSpy.mockResolvedValue({
        ContentType: 'image/jpeg; charset=binary',
        ContentLength: 1234,
      });

      const res = await verificarObjetoSubido('uploads/productos/10/foto.jpg', {
        mimePermitidos: new Map([['image/jpeg', '.jpg']]),
      });
      expect(res).toEqual({
        key: 'uploads/productos/10/foto.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1234,
      });
      expect(sendSpy.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
    });

    it('rechaza y elimina objeto con MIME o tamaño inválido', async () => {
      const sendSpy = jest.spyOn(s3Client, 'send') as unknown as jest.Mock;
      sendSpy
        .mockResolvedValueOnce({ ContentType: 'application/pdf', ContentLength: 100 })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({ ContentType: 'image/png', ContentLength: 10 * 1024 * 1024 + 1 })
        .mockResolvedValueOnce({});

      await expect(
        verificarObjetoSubido('uploads/productos/10/foto.png', {
          mimePermitidos: new Map([['image/png', '.png']]),
        }),
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        verificarObjetoSubido('uploads/productos/10/foto.png', {
          mimePermitidos: new Map([['image/png', '.png']]),
        }),
      ).rejects.toMatchObject({ status: 400 });

      const deleteCalls = sendSpy.mock.calls.filter(([cmd]) => cmd instanceof DeleteObjectCommand);
      expect(deleteCalls.length).toBe(2);
    });

    it('rechaza con 400 si el objeto no existe en S3', async () => {
      const sendSpy = jest.spyOn(s3Client, 'send') as unknown as jest.Mock;
      sendSpy.mockRejectedValueOnce(Object.assign(new Error('NotFound'), { name: 'NotFound' }));
      await expect(
        verificarObjetoSubido('comprobantes/1/2/falta.pdf', { mimePermitidos: new Map([['application/pdf', '.pdf']]) }),
      ).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('generarPresignedDownload y eliminarObjetoS3', () => {
    it('firma descarga solo con keys S3 válidas', async () => {
      const url = await generarPresignedDownload(
        'comprobantes/1/2/comprobante.pdf',
        'comprobante.pdf',
        'application/pdf',
      );
      expect(url).toBe('https://s3.amazonaws.com/mock-signed-url');
      expect(getSignedUrlMock.mock.calls[0][1]).toBeInstanceOf(GetObjectCommand);
      expect(getSignedUrlMock.mock.calls[0][1].input).toMatchObject({
        Bucket: 'tienda-test-bucket',
        Key: 'comprobantes/1/2/comprobante.pdf',
        ResponseContentType: 'application/pdf',
      });

      await expect(generarPresignedDownload('../../etc/passwd')).rejects.toMatchObject({ status: 400 });
    });

    it('elimina objetos S3 válidos y no falla ante errores o keys inválidas', async () => {
      const sendSpy = jest.spyOn(s3Client, 'send') as unknown as jest.Mock;
      sendSpy.mockResolvedValue({});
      await eliminarObjetoS3('uploads/productos/1/item-1.jpg');
      expect(sendSpy).toHaveBeenCalled();
      expect(sendSpy.mock.calls[0][0]).toBeInstanceOf(DeleteObjectCommand);

      await eliminarObjetoS3(null);
      await eliminarObjetoS3('productos/../comprobantes/x.pdf');
      const callsBefore = sendSpy.mock.calls.length;

      sendSpy.mockRejectedValueOnce(new Error('S3 error'));
      await expect(eliminarObjetoS3('comprobantes/1/2/item.pdf')).resolves.not.toThrow();
      expect(callsBefore).toBe(1);
      expect(sendSpy.mock.calls.length).toBe(2);
    });
  });
});
