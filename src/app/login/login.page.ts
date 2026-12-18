import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../services/auth.service';
import { BiometricService } from '../services/biometric.service';
import { ClienteAuthService } from '../services/cliente-auth.service';
import { SucursalService } from '../services/sucursal.service';
import { SyncService } from '../services/sync.service';
import { ToastService } from '../shared/ui/toast.service';
import { ZonelessRefreshService } from '../services/zoneless-refresh.service';

interface TiendaPublica {
  nombre: string | null;
  descripcion: string | null;
  logo: string | null;
}

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
})
export class LoginPage implements OnInit {
  correo = '';
  password = '';
  mostrarPassword = false;
  autenticando = false;
  tienda: TiendaPublica | null = null;
  haySesionGuardada = false;
  readonly googleConfigurado = Boolean(environment.GOOGLE_WEB_CLIENT_ID);
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly clienteAuth = inject(ClienteAuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly imagenes = inject(SucursalService);
  private readonly syncService = inject(SyncService);
  private readonly refresh = inject(ZonelessRefreshService);
  readonly biometric = inject(BiometricService);

  async ngOnInit(): Promise<void> {
    await this.biometric.inicializar();
    this.refresh.refresh();

    if (Capacitor.isNativePlatform()) {
      this.haySesionGuardada =
        (await this.auth.tieneSesionGuardada()) || (await this.clienteAuth.tieneSesionGuardada());
      this.refresh.refresh();
    }

    // Si el usuario ya está autenticado y no tiene biometría habilitada (o en entorno web), redirigir
    if (
      (this.auth.estaAutenticado() || this.clienteAuth.estaAutenticado()) &&
      (!this.biometric.disponible || !this.biometric.habilitado)
    ) {
      if (this.auth.estaAutenticado()) {
        void this.irSegunRol();
        return;
      }
      if (this.clienteAuth.estaAutenticado()) {
        void this.router.navigateByUrl(this.returnUrlCliente(), { replaceUrl: true });
        return;
      }
    }

    this.http.get<TiendaPublica[]>(`${environment.API_BASE_URL}/public/tienda`).subscribe({
      next: (tiendas) => (this.tienda = tiendas.length === 1 ? tiendas[0] : null),
      error: () => undefined,
    });
  }

  get puedeUsarBiometria(): boolean {
    return (
      this.biometric.disponible &&
      this.biometric.habilitado &&
      (this.auth.estaAutenticado() || this.clienteAuth.estaAutenticado() || this.haySesionGuardada)
    );
  }

  async ingresarBiometrico(): Promise<void> {
    if (this.autenticando) return;
    this.autenticando = true;
    try {
      const res = await this.biometric.autenticar('Confirma tu identidad para acceder.');
      if (res.exito) {
        if (Capacitor.isNativePlatform() && !this.auth.estaAutenticado() && !this.clienteAuth.estaAutenticado()) {
          await Promise.all([this.auth.hidratarSesion(), this.clienteAuth.hidratarSesion()]);
          await Promise.all([this.auth.restaurarSesion(), this.clienteAuth.restaurarSesion()]);
        }
        void this.syncService.reintentar();
        if (this.auth.estaAutenticado()) {
          await this.irSegunRol();
        } else if (this.clienteAuth.estaAutenticado()) {
          await this.router.navigateByUrl(this.returnUrlCliente(), { replaceUrl: true });
        } else {
          await this.feedback('No hay sesión disponible en el dispositivo.', 'warning');
        }
      } else if (!res.cancelado) {
        await this.feedback(res.error || 'No fue posible validar tus datos biométricos.');
      }
    } finally {
      this.autenticando = false;
      this.refresh.refresh();
    }
  }

  get nombreTienda(): string {
    return this.tienda?.nombre?.trim() || 'Mi tienda';
  }

  resolverLogo(): string | null {
    return this.imagenes.resolverImagen(this.tienda?.logo);
  }

  async ingresar(): Promise<void> {
    if (this.autenticando) return;
    const correo = this.correo.trim().toLowerCase();
    if (!correo) return this.feedback('Ingresa tu correo.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return this.feedback('Ingresa un correo válido.');
    this.autenticando = true;
    try {
      try {
        await this.auth.iniciarSesionOnline(correo, this.password);
        await this.clienteAuth.cerrarSesionLocal();
        this.password = '';
        void this.syncService.reintentar();
        await this.irSegunRol();
        return;
      } catch (error: unknown) {
        const esErrorConexion =
          error instanceof HttpErrorResponse && (error.status === 0 || error.status === 504 || error.status === 503);
        if (esErrorConexion) {
          const sesionOffline = await this.auth.iniciarSesionOffline(correo, this.password);
          if (sesionOffline) {
            await this.clienteAuth.cerrarSesionLocal();
            this.password = '';
            await this.feedback('Sesión iniciada en modo offline.', 'warning');
            await this.irSegunRol();
            return;
          }
        }
        throw error;
      }
    } catch (error: unknown) {
      await this.feedback(this.mensajeError(error));
    } finally {
      this.autenticando = false;
      this.refresh.refresh();
    }
  }

  async ingresarGoogle(): Promise<void> {
    if (this.autenticando || !this.googleConfigurado) return;
    this.autenticando = true;
    try {
      const sesion = await this.clienteAuth.loginGoogle();
      await this.auth.cerrarSesionLocal();
      await this.clienteAuth.guardarSesion(sesion);
      await this.router.navigateByUrl(this.returnUrlCliente(), { replaceUrl: true });
    } catch (error: unknown) {
      if (!this.clienteAuth.esCancelacionGoogle(error)) await this.feedback(this.mensajeError(error));
    } finally {
      this.autenticando = false;
      this.refresh.refresh();
    }
  }

  private async irSegunRol(): Promise<void> {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const permitidasAdmin = [
      '/home',
      '/pedidos-online',
      '/cajero',
      '/ventas',
      '/caja',
      '/productos',
      '/mermas',
      '/fiados',
      '/categorias',
      '/marcas',
      '/empleados',
      '/configuracion',
    ];

    if (returnUrl) {
      const esValida = permitidasAdmin.includes(returnUrl) || /^\/pedidos-online\/[\w-]+$/.test(returnUrl);
      if (esValida && this.auth.tieneRol('ADMINISTRADOR')) {
        await this.router.navigateByUrl(returnUrl, { replaceUrl: true });
        return;
      }
    }

    await this.router.navigateByUrl(this.auth.tieneRol('ADMINISTRADOR') ? '/home' : '/cajero', { replaceUrl: true });
  }

  private returnUrlCliente(): string {
    const permitidas = ['/checkout', '/carrito', '/catalogo', '/mis-pedidos', '/perfil'];
    const solicitada = this.route.snapshot.queryParamMap.get('returnUrl') || '';
    return permitidas.includes(solicitada) || /^\/mis-pedidos\/[\w-]+$/.test(solicitada) ? solicitada : '/catalogo';
  }

  private async feedback(message: string, color: string = 'danger'): Promise<void> {
    const t = await this.toast.create({
      message,
      duration: 3200,
      position: 'top',
      color,
      cssClass: 'pastel-toast',
    });
    await t.present();
  }

  private mensajeError(error: unknown): string {
    if (!(error instanceof HttpErrorResponse))
      return error instanceof Error && error.message === 'GOOGLE_NOT_CONFIGURED'
        ? 'Google aún no está configurado.'
        : 'No pudimos iniciar sesión.';
    if (error.status === 0) return 'No pudimos conectar con el servidor.';
    return typeof error.error?.message === 'string' ? error.error.message : 'No pudimos iniciar sesión.';
  }
}
