import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ProductosService } from './productos.service';
import { SucursalService } from './sucursal.service';
import { API_BASE_URL } from './tokens';

describe('Flujos de subida sin fallback legacy', () => {
  let http: HttpTestingController;
  let productos: ProductosService;
  let sucursales: SucursalService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'https://api.test' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    productos = TestBed.inject(ProductosService);
    sucursales = TestBed.inject(SucursalService);
  });

  afterEach(() => {
    http.verify();
  });

  it('producto: envía size al presign, sube por PUT y confirma; propaga error sin llamar /imagen', () => {
    const archivo = new Blob(['abc'], { type: 'image/jpeg' });
    let errorRecibido: unknown;
    productos.subirImagen(10, archivo, 'foto.jpg').subscribe({ error: (error) => (errorRecibido = error) });

    const presign = http.expectOne('https://api.test/productos/10/presign-imagen');
    expect(presign.request.method).toBe('POST');
    expect(presign.request.body).toEqual({ mimeType: 'image/jpeg', filename: 'foto.jpg', size: 3 });
    presign.flush({
      uploadUrl: 'https://s3.test/upload',
      key: 'uploads/productos/10/foto.jpg',
      publicUrl: 'https://cdn.test.example.com/uploads/productos/10/foto.jpg',
    });

    const put = http.expectOne('https://s3.test/upload');
    expect(put.request.method).toBe('PUT');
    expect(put.request.headers.get('Content-Type')).toBe('image/jpeg');
    put.flush(null, { status: 500, statusText: 'S3 error' });

    expect(errorRecibido).toBeTruthy();
    http.expectNone('https://api.test/productos/10/confirmar-imagen');
    http.expectNone('https://api.test/productos/10/imagen');
  });

  it('producto: confirma con la key devuelta por el presign', () => {
    const archivo = new Blob(['abcd'], { type: 'image/png' });
    let respuesta: unknown;
    productos.subirImagen(10, archivo, 'foto.png').subscribe({ next: (res) => (respuesta = res) });

    http.expectOne('https://api.test/productos/10/presign-imagen').flush({
      uploadUrl: 'https://s3.test/upload',
      key: 'uploads/productos/10/foto.png',
      publicUrl: 'https://cdn.test.example.com/uploads/productos/10/foto.png',
    });
    http.expectOne('https://s3.test/upload').flush({});
    const confirm = http.expectOne('https://api.test/productos/10/confirmar-imagen');
    expect(confirm.request.method).toBe('POST');
    expect(confirm.request.body).toEqual({ key: 'uploads/productos/10/foto.png' });
    confirm.flush({ id: 'prod10' });

    expect(respuesta).toEqual({ id: 'prod10' });
    http.expectNone('https://api.test/productos/10/imagen');
  });

  it('sucursal: envía size al presign, sube por PUT y confirma; propaga error sin llamar /logo', () => {
    const archivo = new Blob(['logo'], { type: 'image/webp' });
    let errorRecibido: unknown;
    sucursales.subirLogo(1, archivo, 'logo.webp').subscribe({ error: (error) => (errorRecibido = error) });

    const presign = http.expectOne('https://api.test/sucursal/1/presign-logo');
    expect(presign.request.body).toEqual({ mimeType: 'image/webp', filename: 'logo.webp', size: 4 });
    presign.flush({
      uploadUrl: 'https://s3.test/upload-logo',
      key: 'uploads/tienda/1/logo.webp',
      publicUrl: 'https://cdn.test.example.com/uploads/tienda/1/logo.webp',
    });

    const put = http.expectOne('https://s3.test/upload-logo');
    expect(put.request.method).toBe('PUT');
    put.flush(null, { status: 403, statusText: 'Forbidden' });

    expect(errorRecibido).toBeTruthy();
    http.expectNone('https://api.test/sucursal/1/confirmar-logo');
    http.expectNone('https://api.test/sucursal/1/logo');
  });
});
