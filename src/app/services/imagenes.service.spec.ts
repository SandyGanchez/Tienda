import { environment } from '../../environments/environment';
import { ImagenesService } from './imagenes.service';

describe('ImagenesService', () => {
  let servicio: ImagenesService;

  beforeEach(() => {
    sessionStorage.clear();
    servicio = new ImagenesService();
  });

  it('normaliza URLs legacy de S3 y keys relativas hacia UPLOADS_CDN_URL', () => {
    const cdn = environment.UPLOADS_CDN_URL.replace(/\/+$/, '');
    expect(servicio.resolver('https://tienda-donapaty-uploads.s3.us-east-1.amazonaws.com/productos/foto.jpg')).toBe(
      `${cdn}/uploads/productos/foto.jpg`,
    );
    expect(servicio.resolver('productos/foto.jpg')).toBe(`${cdn}/uploads/productos/foto.jpg`);
    expect(servicio.resolver('tienda/logo.png')).toBe(`${cdn}/uploads/tienda/logo.png`);
    expect(servicio.resolver('/uploads/productos/foto.jpg')).toBe(`${cdn}/uploads/productos/foto.jpg`);
    expect(servicio.resolver('uploads/tienda/1/logo.webp')).toBe(`${cdn}/uploads/tienda/1/logo.webp`);
  });

  it('conserva URLs absolutas externas y ya normalizadas', () => {
    expect(servicio.resolver('https://images.openfoodfacts.org/producto.jpg')).toBe(
      'https://images.openfoodfacts.org/producto.jpg',
    );
    const cdn = environment.UPLOADS_CDN_URL.replace(/\/+$/, '');
    expect(servicio.resolver(`${cdn}/uploads/productos/1/foto.jpg`)).toBe(`${cdn}/uploads/productos/1/foto.jpg`);
  });

  it('nunca resuelve comprobantes privados a URL pública', () => {
    expect(servicio.resolver('comprobantes/privado.pdf')).toBeNull();
    expect(
      servicio.resolver('https://tienda-donapaty-uploads.s3.us-east-1.amazonaws.com/comprobantes/privado.pdf'),
    ).toBeNull();
    expect(
      servicio.resolver('https://bucket.s3.us-east-1.amazonaws.com/comprobantes/x.jpg?X-Amz-Signature=abc'),
    ).toBeNull();
  });

  it('marca imágenes fallidas y permite limpiar el fallo', () => {
    const url = 'productos/roto.jpg';
    expect(servicio.resolver(url)).toBe(
      `${environment.UPLOADS_CDN_URL.replace(/\/+$/, '')}/uploads/productos/roto.jpg`,
    );
    servicio.marcarFallida(url);
    expect(servicio.esFallida(url)).toBe(true);
    expect(servicio.resolver(url)).toBeNull();
    servicio.limpiarFallida(url);
    expect(servicio.resolver(url)).not.toBeNull();
    expect(servicio.resolverAvatar(null)).toBe(servicio.AVATAR_GENERICO);
  });
});
