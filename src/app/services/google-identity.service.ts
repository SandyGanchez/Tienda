import { Injectable } from '@angular/core';
import { SocialLogin, SocialLoginError } from '@capgo/capacitor-social-login';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class GoogleIdentityService {
  private inicializado = false;
  private inicializacion?: Promise<void>;
  private loginEnCurso: Promise<string> | null = null;

  async obtenerIdToken(): Promise<string> {
    if (!environment.GOOGLE_WEB_CLIENT_ID) throw new Error('GOOGLE_NOT_CONFIGURED');
    if (!this.loginEnCurso) {
      this.loginEnCurso = this.ejecutarLogin().finally(() => {
        this.loginEnCurso = null;
      });
    }
    return this.loginEnCurso;
  }

  private async ejecutarLogin(): Promise<string> {
    await this.asegurarInicializacion();
    const resultado = await SocialLogin.login({
      provider: 'google',
      options: {},
    });
    const idToken = 'idToken' in resultado.result ? resultado.result.idToken : null;
    if (!idToken) throw new Error('GOOGLE_ID_TOKEN_MISSING');
    return idToken;
  }

  private async asegurarInicializacion(): Promise<void> {
    if (this.inicializado) return;
    if (!this.inicializacion) {
      this.inicializacion = SocialLogin.initialize({
        google: {
          webClientId: environment.GOOGLE_WEB_CLIENT_ID,
          mode: 'online',
          // Solo necesitamos el idToken: evita la segunda UI de AuthorizationClient.
          skipAuthOnlyAuthorizationAfterSignIn: true,
        },
      })
        .then(() => {
          this.inicializado = true;
        })
        .finally(() => {
          this.inicializacion = undefined;
        });
    }
    await this.inicializacion;
  }

  async logout(): Promise<void> {
    if (!this.inicializado) return;
    try {
      await SocialLogin.logout({ provider: 'google' });
    } catch {
      /* La sesión local ya fue cerrada. */
    }
  }

  esCancelacion(error: unknown): boolean {
    return (error as SocialLoginError | undefined)?.code === 'USER_CANCELLED';
  }
}
