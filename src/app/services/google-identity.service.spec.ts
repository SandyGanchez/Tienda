import { SocialLogin } from '@capgo/capacitor-social-login';
import { environment } from '../../environments/environment';
import { GoogleIdentityService } from './google-identity.service';

describe('GoogleIdentityService', () => {
  let servicio: GoogleIdentityService;

  beforeEach(() => {
    servicio = new GoogleIdentityService();
  });

  it('inicializa una sola vez con skipAuthOnlyAuthorizationAfterSignIn y comparte login concurrente', async () => {
    const init = spyOn(SocialLogin, 'initialize').and.resolveTo();
    let resolverLogin!: (resultado: unknown) => void;
    const login = spyOn(SocialLogin, 'login').and.returnValue(
      new Promise((resolve) => {
        resolverLogin = resolve;
      }) as never,
    );

    const p1 = servicio.obtenerIdToken();
    const p2 = servicio.obtenerIdToken();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(init).toHaveBeenCalledTimes(1);
    expect(init).toHaveBeenCalledWith({
      google: {
        webClientId: environment.GOOGLE_WEB_CLIENT_ID,
        mode: 'online',
        skipAuthOnlyAuthorizationAfterSignIn: true,
      },
    });
    expect(login).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledWith({ provider: 'google', options: {} });

    resolverLogin({ result: { idToken: 'id-token-123' } });
    expect(await p1).toBe('id-token-123');
    expect(await p2).toBe('id-token-123');
  });

  it('permite un nuevo login tras completar sin reinicializar', async () => {
    const init = spyOn(SocialLogin, 'initialize').and.resolveTo();
    const login = spyOn(SocialLogin, 'login').and.returnValues(
      Promise.resolve({ result: { idToken: 'token-1' } }) as never,
      Promise.resolve({ result: { idToken: 'token-2' } }) as never,
    );

    expect(await servicio.obtenerIdToken()).toBe('token-1');
    expect(await servicio.obtenerIdToken()).toBe('token-2');
    expect(init).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledTimes(2);
  });

  it('reintenta la inicialización si falló en el intento anterior', async () => {
    const init = spyOn(SocialLogin, 'initialize').and.returnValues(
      Promise.reject(new Error('init falló')) as never,
      Promise.resolve() as never,
    );
    spyOn(SocialLogin, 'login').and.resolveTo({ result: { idToken: 'token-ok' } } as never);

    await expectAsync(servicio.obtenerIdToken()).toBeRejectedWithError('init falló');
    expect(await servicio.obtenerIdToken()).toBe('token-ok');
    expect(init).toHaveBeenCalledTimes(2);
  });
});
