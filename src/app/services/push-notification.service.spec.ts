import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { ToastService } from '../shared/ui/toast.service';
import { environment } from '../../environments/environment';
import { AUTH_SESSION_STORE, CLIENTE_SESSION_STORE, PUSH_NOTIFICATIONS } from './tokens';
import { PushNotificationService } from './push-notification.service';

describe('PushNotificationService', () => {
  let servicio: PushNotificationService;
  let httpMock: HttpTestingController;
  let authStore: { token: string | null };
  let push: {
    checkPermissions: jasmine.Spy;
    requestPermissions: jasmine.Spy;
    createChannel: jasmine.Spy;
    addListener: jasmine.Spy;
    register: jasmine.Spy;
  };

  beforeEach(() => {
    localStorage.clear();
    authStore = { token: null };
    push = {
      checkPermissions: jasmine.createSpy('checkPermissions').and.resolveTo({ receive: 'prompt' }),
      requestPermissions: jasmine.createSpy('requestPermissions').and.resolveTo({ receive: 'granted' }),
      createChannel: jasmine.createSpy('createChannel').and.resolveTo(),
      addListener: jasmine.createSpy('addListener').and.resolveTo({ remove: () => Promise.resolve() }),
      register: jasmine.createSpy('register').and.resolveTo(),
    };

    TestBed.configureTestingModule({
      providers: [
        PushNotificationService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { url: '/', navigateByUrl: jasmine.createSpy('navigateByUrl') } },
        { provide: ToastService, useValue: { create: jasmine.createSpy('create') } },
        { provide: AUTH_SESSION_STORE, useValue: authStore },
        { provide: CLIENTE_SESSION_STORE, useValue: { token: null } },
        { provide: PUSH_NOTIFICATIONS, useValue: push },
      ],
    });

    spyOn(Capacitor, 'isNativePlatform').and.returnValue(true);
    servicio = TestBed.inject(PushNotificationService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('en arranque pasivo no solicita permiso ni registra push', async () => {
    await servicio.inicializar();

    expect(push.checkPermissions).toHaveBeenCalledTimes(1);
    expect(push.requestPermissions).not.toHaveBeenCalled();
    expect(push.register).not.toHaveBeenCalled();
    expect(servicio.tokenActual).toBeNull();
    expect(servicio.ultimoError).toContain('Activa las notificaciones');
  });

  it('solo solicita permiso cuando la activación es explícita (forzar=true)', async () => {
    await servicio.inicializar(true);

    expect(push.checkPermissions).toHaveBeenCalledTimes(1);
    expect(push.requestPermissions).toHaveBeenCalledTimes(1);
    expect(push.register).toHaveBeenCalledTimes(1);
    expect(push.addListener).toHaveBeenCalledTimes(4);
  });

  it('comparte la inicialización concurrente y registra listeners una sola vez', async () => {
    await Promise.all([servicio.inicializar(true), servicio.inicializar(true)]);

    expect(push.checkPermissions).toHaveBeenCalledTimes(1);
    expect(push.requestPermissions).toHaveBeenCalledTimes(1);
    expect(push.register).toHaveBeenCalledTimes(1);
    expect(push.addListener).toHaveBeenCalledTimes(4);

    await servicio.inicializar(true);
    expect(push.register).toHaveBeenCalledTimes(2);
    expect(push.addListener).toHaveBeenCalledTimes(4);
  });

  it('si hay una comprobación pasiva en curso y luego se fuerza, espera y pide permiso', async () => {
    let resolverCheck!: (estado: unknown) => void;
    const primeraComprobacion = new Promise((resolve) => (resolverCheck = resolve));
    push.checkPermissions.and.returnValues(primeraComprobacion, Promise.resolve({ receive: 'prompt' }));

    const pasiva = servicio.inicializar();
    const forzada = servicio.inicializar(true);
    expect(push.requestPermissions).not.toHaveBeenCalled();

    resolverCheck({ receive: 'prompt' });
    await Promise.all([pasiva, forzada]);

    expect(push.checkPermissions).toHaveBeenCalledTimes(2);
    expect(push.requestPermissions).toHaveBeenCalledTimes(1);
    expect(push.register).toHaveBeenCalledTimes(1);
  });

  it('deduplica sincronizaciones concurrentes del token contra el backend', async () => {
    authStore.token = 'jwt-empleado';

    const p1 = servicio.sincronizarTokenConBackend('token-fcm', 'ANDROID');
    const p2 = servicio.sincronizarTokenConBackend('token-fcm', 'ANDROID');
    const req = httpMock.expectOne(`${environment.API_BASE_URL}/notificaciones/token`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      token: 'token-fcm',
      plataforma: 'ANDROID',
      dispositivo: 'Android Device',
    });
    req.flush({ ok: true });

    expect(await p1).toBeTrue();
    expect(await p2).toBeTrue();
  });
});
