import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthSession, AuthSessionOffline, AuthSessionOnline, EmpleadoSesion, Rol } from '../models/auth';
import { AuthSessionStore } from './auth-session.service';
import { BiometricService } from './biometric.service';
import { GoogleIdentityService } from './google-identity.service';
import { PushNotificationService } from './push-notification.service';
import { SqliteService } from './sqlite.service';
import {
  crearSesionOffline,
  esSesionOfflineVigente,
  normalizarRespuestaEmpleado,
  normalizarSesionEmpleado,
} from './session/session-codec';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly store = inject(AuthSessionStore);
  private readonly google = inject(GoogleIdentityService);
  private readonly sqlite = inject(SqliteService);
  private readonly pushService = inject(PushNotificationService);
  private readonly biometric = inject(BiometricService);
  readonly sesion$ = this.store.sesion$;
  private loginOnlineEnCurso: Promise<AuthSessionOnline> | null = null;
  private loginGoogleEnCurso: Promise<AuthSessionOnline> | null = null;

  get sesion(): AuthSession | null {
    return this.store.sesion;
  }

  get modo(): 'online' | 'offline' | null {
    return this.sesion?.modo ?? null;
  }

  get token(): string | null {
    const sesion = this.sesion;
    return sesion?.modo === 'online' ? sesion.token : null;
  }

  get estaOffline(): boolean {
    return this.modo === 'offline';
  }

  estaAutenticado(): boolean {
    const sesion = this.sesion;
    if (!sesion) return false;
    if (sesion.modo === 'offline') return esSesionOfflineVigente(sesion);
    return Boolean(sesion.token);
  }

  tieneRol(...roles: Rol[]): boolean {
    return Boolean(this.sesion && roles.includes(this.sesion.empleado.cargo));
  }

  /** Hidrata la sesión persistida. En Android con biometría habilitada exige desbloqueo previo. */
  async hidratarSesion(): Promise<void> {
    if (!this.biometric.puedeRestaurarSesion) return;
    await this.store.hidratarDesdeDisco();
    const sesion = this.store.sesion;
    if (sesion?.modo === 'offline' && !esSesionOfflineVigente(sesion)) {
      await this.cerrarSesionLocal();
    }
  }

  async tieneSesionGuardada(): Promise<boolean> {
    return this.store.tienePersistida();
  }

  login(correo: string, password: string): Observable<{ token: string; empleado: EmpleadoSesion }> {
    return this.http.post<{ token: string; empleado: EmpleadoSesion }>(`${environment.API_BASE_URL}/auth/login`, {
      correo: correo.trim().toLowerCase(),
      password,
    });
  }

  iniciarSesionOnline(correo: string, password: string): Promise<AuthSessionOnline> {
    if (!this.loginOnlineEnCurso) {
      this.loginOnlineEnCurso = this.ejecutarInicioSesionOnline(correo, password).finally(() => {
        this.loginOnlineEnCurso = null;
      });
    }
    return this.loginOnlineEnCurso;
  }

  private async ejecutarInicioSesionOnline(correo: string, password: string): Promise<AuthSessionOnline> {
    const respuesta = await firstValueFrom(this.login(correo, password));
    const sesion = normalizarRespuestaEmpleado(respuesta);
    if (!sesion) throw new Error('Respuesta de autenticación inválida.');

    await this.establecerSesion(sesion);

    if (this.sqlite.disponible) {
      try {
        await this.sqlite.guardarUsuarioOffline(sesion.empleado, password);
      } catch (error) {
        console.warn('[Auth] No se pudo registrar la credencial offline en este dispositivo:', error);
      }
    }
    return sesion;
  }

  async iniciarSesionOffline(correo: string, password: string): Promise<AuthSessionOffline | null> {
    if (!this.sqlite.disponible) return null;
    let empleado: EmpleadoSesion | null = null;
    try {
      empleado = await this.sqlite.verificarUsuarioOffline(correo, password);
    } catch (error) {
      console.warn('[Auth] No se pudo verificar la credencial offline:', error);
      return null;
    }
    if (!empleado) return null;

    const sesion = crearSesionOffline(empleado);
    await this.establecerSesion(sesion);
    return sesion;
  }

  loginGoogleEmpleado(): Promise<AuthSessionOnline> {
    if (!this.loginGoogleEnCurso) {
      this.loginGoogleEnCurso = this.ejecutarLoginGoogleEmpleado().finally(() => {
        this.loginGoogleEnCurso = null;
      });
    }
    return this.loginGoogleEnCurso;
  }

  private async ejecutarLoginGoogleEmpleado(): Promise<AuthSessionOnline> {
    const idToken = await this.google.obtenerIdToken();
    const respuesta = await firstValueFrom(
      this.http.post<{ token: string; empleado: EmpleadoSesion }>(`${environment.API_BASE_URL}/auth/google`, {
        idToken,
      }),
    );
    const sesion = normalizarRespuestaEmpleado(respuesta);
    if (!sesion) throw new Error('Respuesta de autenticación inválida.');
    await this.establecerSesion(sesion);
    return sesion;
  }

  /** Alias de compatibilidad. */
  loginGoogle(): Promise<AuthSessionOnline> {
    return this.loginGoogleEmpleado();
  }

  async guardarSesion(sesion: AuthSession): Promise<void> {
    await this.establecerSesion(sesion);
  }

  private async establecerSesion(sesion: AuthSession): Promise<void> {
    const normalizada = normalizarSesionEmpleado(sesion);
    if (!normalizada) throw new Error('La sesión no es válida.');
    this.store.guardar(normalizada);
    await this.store.persistir(normalizada);
    if (normalizada.modo === 'online') {
      void this.pushService.sincronizarTokenConBackend();
    }
  }

  me(): Observable<{ empleado: EmpleadoSesion }> {
    return this.http.get<{ empleado: EmpleadoSesion }>(`${environment.API_BASE_URL}/auth/me`);
  }

  async restaurarSesion(): Promise<void> {
    const actual = this.sesion;
    if (!actual) return;

    if (actual.modo === 'offline') {
      if (!esSesionOfflineVigente(actual)) {
        await this.cerrarSesionLocal();
      }
      return;
    }

    try {
      const respuesta = await firstValueFrom(this.me());
      const actualizada = normalizarSesionEmpleado({
        modo: 'online',
        token: actual.token,
        empleado: respuesta.empleado,
      });
      if (actualizada) {
        await this.guardarSesion(actualizada);
      } else {
        await this.cerrarSesionLocal();
      }
    } catch (error: unknown) {
      const esOffline = error instanceof HttpErrorResponse && (error.status === 0 || error.status === 504);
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

  limpiarSesion(): void {
    this.store.limpiar();
    void this.store.eliminarPersistida();
  }

  async cerrarSesionLocal(): Promise<void> {
    this.store.limpiar();
    await this.store.eliminarPersistida();
  }

  esCancelacionGoogle(error: unknown): boolean {
    return this.google.esCancelacion(error);
  }
}
