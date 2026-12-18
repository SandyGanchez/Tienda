import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { environment } from '../../environments/environment';
import { BiometricService } from './biometric.service';
import { ClienteAuthService } from './cliente-auth.service';
import { ClienteSessionStore } from './cliente-session.service';
import { GoogleIdentityService } from './google-identity.service';
import { PushNotificationService } from './push-notification.service';

describe('ClienteAuthService · login Google single-flight', () => {
  let servicio: ClienteAuthService;
  let google: { obtenerIdToken: jasmine.Spy };
  let http: HttpTestingController;

  beforeEach(() => {
    google = { obtenerIdToken: jasmine.createSpy('obtenerIdToken') };
    TestBed.configureTestingModule({
      providers: [
        ClienteAuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl: jasmine.createSpy('navigateByUrl') } },
        {
          provide: ClienteSessionStore,
          useValue: { guardar: jasmine.createSpy('guardar'), persistir: jasmine.createSpy('persistir') },
        },
        { provide: GoogleIdentityService, useValue: google },
        { provide: PushNotificationService, useValue: { sincronizarTokenConBackend: jasmine.createSpy('sync') } },
        { provide: BiometricService, useValue: { puedeRestaurarSesion: true } },
      ],
    });
    servicio = TestBed.inject(ClienteAuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('comparte la petición HTTP si se pulsa dos veces Google', async () => {
    let resolverToken!: (token: string) => void;
    google.obtenerIdToken.and.returnValue(new Promise<string>((resolve) => (resolverToken = resolve)));

    const p1 = servicio.loginGoogle();
    const p2 = servicio.loginGoogle();
    resolverToken('id-token-cliente');
    await Promise.resolve();

    const req = http.expectOne(`${environment.API_BASE_URL}/auth/google/cliente`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ idToken: 'id-token-cliente' });
    req.flush({
      token: 'jwt-cliente',
      cliente: {
        id: 'c-1',
        nombre: 'Cliente',
        apellidoPat: 'Prueba',
        apellidoMat: null,
        correo: 'cliente@example.com',
        fotoPerfil: null,
        estadoCliente: true,
        fechaRegistro: '2026-01-01T00:00:00.000Z',
        ultimoAcceso: null,
        rol: 'CLIENTE',
      },
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.token).toBe('jwt-cliente');
    expect(r2).toBe(r1);
    expect(google.obtenerIdToken).toHaveBeenCalledTimes(1);
  });
});
