import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthSession, AuthSessionOffline, EmpleadoSesion } from '../../models/auth';
import { AuthSessionStore } from '../auth-session.service';
import { AuthService } from '../auth.service';
import { BiometricService } from '../biometric.service';
import { GoogleIdentityService } from '../google-identity.service';
import { PushNotificationService } from '../push-notification.service';
import { SqliteService } from '../sqlite.service';

class FakeAuthStore {
  sesion: AuthSession | null = null;
  guardar = jasmine.createSpy('guardar').and.callFake((s: AuthSession) => {
    this.sesion = s;
  });
  limpiar = jasmine.createSpy('limpiar').and.callFake(() => {
    this.sesion = null;
  });
  persistir = jasmine.createSpy('persistir').and.returnValue(Promise.resolve());
  eliminarPersistida = jasmine.createSpy('eliminarPersistida').and.returnValue(Promise.resolve());
  hidratarDesdeDisco = jasmine.createSpy('hidratarDesdeDisco').and.returnValue(Promise.resolve());
  tienePersistida = jasmine.createSpy('tienePersistida').and.returnValue(Promise.resolve(false));
}

describe('AuthService (sesión online/offline)', () => {
  let service: AuthService;
  let store: FakeAuthStore;
  let sqlite: {
    disponible: boolean;
    guardarUsuarioOffline: jasmine.Spy;
    verificarUsuarioOffline: jasmine.Spy;
  };
  let httpMock: HttpTestingController;
  let push: { sincronizarTokenConBackend: jasmine.Spy; desregistrarToken: jasmine.Spy };
  let google: { obtenerIdToken: jasmine.Spy; esCancelacion: () => boolean; logout: () => Promise<void> };
  let biometric: { puedeRestaurarSesion: boolean };

  const empleado: EmpleadoSesion = {
    id: '2',
    idEmp: 2,
    nombre: 'Ana Ruiz',
    nombreEmp: 'Ana',
    apellidoPatEmp: 'Ruiz',
    apellidoMatEmp: null,
    correo: 'ana@tienda.com',
    telefono: null,
    fechaIngreso: null,
    fotoPerfil: null,
    cargoId: '2',
    cargo: 'CAJERO',
    sucursalId: '1',
    idSuc: 1,
    nombreSuc: 'Central',
    estadoEmp: true,
  };

  beforeEach(() => {
    store = new FakeAuthStore();
    sqlite = {
      disponible: true,
      guardarUsuarioOffline: jasmine.createSpy('guardarUsuarioOffline').and.returnValue(Promise.resolve()),
      verificarUsuarioOffline: jasmine.createSpy('verificarUsuarioOffline'),
    };
    push = {
      sincronizarTokenConBackend: jasmine.createSpy('sincronizarTokenConBackend'),
      desregistrarToken: jasmine.createSpy('desregistrarToken').and.returnValue(Promise.resolve()),
    };
    google = {
      obtenerIdToken: jasmine.createSpy('obtenerIdToken'),
      esCancelacion: () => false,
      logout: () => Promise.resolve(),
    };
    biometric = { puedeRestaurarSesion: true };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        AuthService,
        { provide: Router, useValue: { navigateByUrl: jasmine.createSpy('navigateByUrl') } },
        { provide: AuthSessionStore, useValue: store },
        { provide: SqliteService, useValue: sqlite },
        { provide: PushNotificationService, useValue: push },
        { provide: BiometricService, useValue: biometric },
        { provide: GoogleIdentityService, useValue: google },
      ],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('inicia sesión offline sin token falso y persiste una sesión offline con expiración', async () => {
    sqlite.verificarUsuarioOffline.and.returnValue(Promise.resolve(empleado));

    const sesion = await service.iniciarSesionOffline('ana@tienda.com', 'Secreta-2026!');

    expect(sesion?.modo).toBe('offline');
    expect((sesion as AuthSessionOffline).expiraEn).toBeTruthy();
    expect((sesion as unknown as { token?: string }).token).toBeUndefined();
    expect(service.modo).toBe('offline');
    expect(service.token).toBeNull();
    expect(service.estaAutenticado()).toBe(true);
    expect(store.guardar).toHaveBeenCalled();
    expect(push.sincronizarTokenConBackend).not.toHaveBeenCalled();
  });

  it('no permite login offline si la credencial no existe (p. ej. admin sembrado antiguo)', async () => {
    sqlite.verificarUsuarioOffline.and.returnValue(Promise.resolve(null));
    const sesion = await service.iniciarSesionOffline('admin@tienda.com', 'admin1234');
    expect(sesion).toBeNull();
    expect(service.estaAutenticado()).toBe(false);
    expect(store.guardar).not.toHaveBeenCalled();
  });

  it('considera no autenticada una sesión offline expirada', () => {
    store.sesion = {
      modo: 'offline',
      empleado,
      expiraEn: new Date(Date.now() - 1000).toISOString(),
    };
    expect(service.estaAutenticado()).toBe(false);
  });

  it('login online guarda sesión con JWT, registra credencial offline y no retiene la contraseña', async () => {
    const promise = service.iniciarSesionOnline('Ana@Tienda.com', 'Secreta-2026!');
    const req = httpMock.expectOne(`${environment.API_BASE_URL}/auth/login`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ correo: 'ana@tienda.com', password: 'Secreta-2026!' });
    req.flush({ token: 'jwt-real', empleado });

    const sesion = await promise;
    expect(sesion.modo).toBe('online');
    expect(service.token).toBe('jwt-real');
    expect(store.guardar).toHaveBeenCalledWith(jasmine.objectContaining({ modo: 'online', token: 'jwt-real' }));
    expect(sqlite.guardarUsuarioOffline).toHaveBeenCalledWith(empleado, 'Secreta-2026!');
    expect(JSON.stringify(Object.keys(service as unknown as Record<string, unknown>))).not.toContain('credential');
    expect(service.estaAutenticado()).toBe(true);
  });

  it('no marca sesión autenticada si el backend devuelve un token offline falso', async () => {
    sqlite.disponible = false;
    const promise = service.iniciarSesionOnline('ana@tienda.com', 'x');
    const req = httpMock.expectOne(`${environment.API_BASE_URL}/auth/login`);
    req.flush({ token: 'offline-token-123', empleado });
    await expectAsync(promise).toBeRejected();
    expect(store.guardar).not.toHaveBeenCalled();
  });

  it('deduplica doble tap en login online (una sola petición POST y una sola credencial)', async () => {
    const p1 = service.iniciarSesionOnline('ana@tienda.com', 'Secreta-2026!');
    const p2 = service.iniciarSesionOnline('ana@tienda.com', 'Secreta-2026!');
    const req = httpMock.expectOne(`${environment.API_BASE_URL}/auth/login`);
    req.flush({ token: 'jwt-real', empleado });

    const [s1, s2] = await Promise.all([p1, p2]);
    expect(s1).toBe(s2);
    expect(httpMock.match(`${environment.API_BASE_URL}/auth/login`).length).toBe(0);
    expect(store.guardar).toHaveBeenCalledTimes(1);
    expect(sqlite.guardarUsuarioOffline).toHaveBeenCalledTimes(1);
  });

  it('deduplica doble tap en login Google de empleado', async () => {
    google.obtenerIdToken.and.resolveTo('id-token-empleado');
    const p1 = service.loginGoogleEmpleado();
    const p2 = service.loginGoogleEmpleado();
    await Promise.resolve();

    const req = httpMock.expectOne(`${environment.API_BASE_URL}/auth/google`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ idToken: 'id-token-empleado' });
    req.flush({ token: 'jwt-google', empleado });

    const [s1, s2] = await Promise.all([p1, p2]);
    expect(s1).toBe(s2);
    expect(s1.token).toBe('jwt-google');
    expect(google.obtenerIdToken).toHaveBeenCalledTimes(1);
  });
});
