import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { ClienteAuthSession, ClienteSesion } from '../models/cliente-auth';
import { BiometricService } from './biometric.service';
import { ClienteSessionStore } from './cliente-session.service';
import { GoogleIdentityService } from './google-identity.service';
import { PushNotificationService } from './push-notification.service';
import { normalizarSesionCliente } from './session/session-codec';

@Injectable({ providedIn: 'root' })
export class ClienteAuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly store = inject(ClienteSessionStore);
  private readonly google = inject(GoogleIdentityService);
  private readonly pushService = inject(PushNotificationService);
  private readonly biometric = inject(BiometricService);
  readonly sesion$ = this.store.sesion$;
  private loginGoogleEnCurso: Promise<ClienteAuthSession> | null = null;

  get sesion(): ClienteAuthSession | null {
    return this.store.sesion;
  }

  get token(): string | null {
    return this.sesion?.token ?? null;
  }

  estaAutenticado(): boolean {
    return Boolean(this.sesion?.token);
  }

  async hidratarSesion(): Promise<void> {
    if (!this.biometric.puedeRestaurarSesion) return;
    await this.store.hidratarDesdeDisco();
  }

  async tieneSesionGuardada(): Promise<boolean> {
    return this.store.tienePersistida();
  }

  loginGoogle(): Promise<ClienteAuthSession> {
    if (!this.loginGoogleEnCurso) {
      this.loginGoogleEnCurso = this.ejecutarLoginGoogle().finally(() => {
        this.loginGoogleEnCurso = null;
      });
    }
    return this.loginGoogleEnCurso;
  }

  private async ejecutarLoginGoogle(): Promise<ClienteAuthSession> {
    const idToken = await this.google.obtenerIdToken();
    const respuesta = await firstValueFrom(
      this.http.post<{ token: string; cliente: ClienteSesion }>(`${environment.API_BASE_URL}/auth/google/cliente`, {
        idToken,
      }),
    );
    const sesion = normalizarSesionCliente(respuesta);
    if (!sesion) throw new Error('Respuesta de autenticación inválida.');
    return sesion;
  }

  async guardarSesion(sesion: ClienteAuthSession): Promise<void> {
    const normalizada = normalizarSesionCliente(sesion);
    if (!normalizada) throw new Error('La sesión no es válida.');
    this.store.guardar(normalizada);
    await this.store.persistir(normalizada);
    void this.pushService.sincronizarTokenConBackend();
  }

  limpiarSesion(): void {
    this.store.limpiar();
    void this.store.eliminarPersistida();
  }

  me(): Observable<{ cliente: ClienteSesion }> {
    return this.http.get<{ cliente: ClienteSesion }>(`${environment.API_BASE_URL}/auth/cliente/me`);
  }

  async restaurarSesion(): Promise<void> {
    const actual = this.sesion;
    if (!actual) return;
    try {
      const respuesta = await firstValueFrom(this.me());
      await this.guardarSesion({ modo: 'online', token: actual.token, cliente: respuesta.cliente });
    } catch (error: unknown) {
      const esOffline =
        error instanceof HttpErrorResponse && (error.status === 0 || error.status === 503 || error.status === 504);
      if (!esOffline) {
        await this.cerrarSesionLocal();
      }
    }
  }

  async logout(): Promise<void> {
    await this.pushService.desregistrarToken();
    this.store.limpiar();
    await this.store.eliminarPersistida();
    await this.google.logout();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  async cerrarSesionLocal(): Promise<void> {
    this.store.limpiar();
    await this.store.eliminarPersistida();
  }

  esCancelacionGoogle(error: unknown): boolean {
    return this.google.esCancelacion(error);
  }
}
