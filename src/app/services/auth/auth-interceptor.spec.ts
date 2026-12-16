import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthInterceptor } from '../auth.interceptor';
import { API_BASE_URL, AUTH_SESSION_STORE, CLIENTE_SESSION_STORE } from '../tokens';

class FakeSessionStore {
  token: string | null = null;
  limpiar = jasmine.createSpy('limpiar');
}

describe('AuthInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let auth: FakeSessionStore;
  let cliente: FakeSessionStore;
  const apiUrl = 'https://api.tienda.test';

  beforeEach(() => {
    auth = new FakeSessionStore();
    cliente = new FakeSessionStore();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: API_BASE_URL, useValue: apiUrl },
        { provide: AUTH_SESSION_STORE, useValue: auth },
        { provide: CLIENTE_SESSION_STORE, useValue: cliente },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('adjunta el token de empleado solo a rutas de empleado', () => {
    auth.token = 'jwt-empleado';
    http.get(`${apiUrl}/ventas`).subscribe();
    const req = httpMock.expectOne(`${apiUrl}/ventas`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer jwt-empleado');
    req.flush({});
  });

  it('nunca usa el token de empleado como fallback en rutas de cliente', () => {
    auth.token = 'jwt-empleado';
    http.get(`${apiUrl}/cliente/pedidos`).subscribe();
    const req = httpMock.expectOne(`${apiUrl}/cliente/pedidos`);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('adjunta token de cliente en rutas de cliente y no lo manda a rutas de empleado', () => {
    cliente.token = 'jwt-cliente';
    http.get(`${apiUrl}/auth/cliente/me`).subscribe();
    const reqCli = httpMock.expectOne(`${apiUrl}/auth/cliente/me`);
    expect(reqCli.request.headers.get('Authorization')).toBe('Bearer jwt-cliente');
    reqCli.flush({});

    http.get(`${apiUrl}/auth/me`).subscribe();
    const reqEmp = httpMock.expectOne(`${apiUrl}/auth/me`);
    expect(reqEmp.request.headers.has('Authorization')).toBe(false);
    reqEmp.flush({});
  });

  it('no adjunta token en endpoints públicos ni externos', () => {
    auth.token = 'jwt-empleado';
    http.post(`${apiUrl}/auth/login`, {}).subscribe();
    const login = httpMock.expectOne(`${apiUrl}/auth/login`);
    expect(login.request.headers.has('Authorization')).toBe(false);
    login.flush({});

    http.put('https://bucket.s3.amazonaws.com/productos/a.jpg', {}).subscribe();
    const externo = httpMock.expectOne('https://bucket.s3.amazonaws.com/productos/a.jpg');
    expect(externo.request.headers.has('Authorization')).toBe(false);
    externo.flush({});
  });

  it('en 401 limpia únicamente la sesión de la audiencia usada', () => {
    auth.token = 'jwt-empleado';
    cliente.token = 'jwt-cliente';

    http.get(`${apiUrl}/ventas`).subscribe({ error: () => undefined });
    const reqEmp = httpMock.expectOne(`${apiUrl}/ventas`);
    reqEmp.flush({ message: 'No autorizado' }, { status: 401, statusText: 'Unauthorized' });
    expect(auth.limpiar).toHaveBeenCalledTimes(1);
    expect(cliente.limpiar).not.toHaveBeenCalled();

    http.get(`${apiUrl}/cliente/pedidos`).subscribe({ error: () => undefined });
    const reqCli = httpMock.expectOne(`${apiUrl}/cliente/pedidos`);
    reqCli.flush({ message: 'No autorizado' }, { status: 401, statusText: 'Unauthorized' });
    expect(cliente.limpiar).toHaveBeenCalledTimes(1);
  });
});
