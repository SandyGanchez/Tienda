import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { UiSpinnerComponent } from '../shared/ui/spinner.component';
import { AuthService } from '../services/auth.service';
import { ClienteAuthService } from '../services/cliente-auth.service';
import { BiometricService } from '../services/biometric.service';
import { PushNotificationService } from '../services/push-notification.service';
import { SyncService } from '../services/sync.service';

@Component({
  selector: 'app-startup',
  templateUrl: './startup.component.html',
  styleUrls: ['./startup.component.scss'],
  standalone: true,
  imports: [CommonModule, UiSpinnerComponent],
})
export class StartupComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly clienteAuth = inject(ClienteAuthService);
  private readonly biometric = inject(BiometricService);
  private readonly router = inject(Router);
  private readonly pushService = inject(PushNotificationService);
  private readonly syncService = inject(SyncService);

  async ngOnInit(): Promise<void> {
    try {
      // 1. Inicializar detector biométrico antes de tocar cualquier sesión persistida
      await this.biometric.inicializar();

      const esNativo = Capacitor.isNativePlatform();
      if (esNativo) {
        const haySesionGuardada =
          (await this.auth.tieneSesionGuardada()) || (await this.clienteAuth.tieneSesionGuardada());

        // 2. En Android con biometría habilitada, validar biometría ANTES de hidratar tokens/sesión
        if (haySesionGuardada && this.biometric.disponible && this.biometric.habilitado) {
          const resultado = await this.biometric.autenticar('Confirma tu identidad para acceder a Tienda Doña Paty');
          if (!resultado.exito) {
            await this.router.navigateByUrl('/login', { replaceUrl: true });
            return;
          }
        }

        // 3. Hidratar sesiones desde almacenamiento seguro (Keystore/Keychain)
        await Promise.all([this.auth.hidratarSesion(), this.clienteAuth.hidratarSesion()]);
      }

      // 4. Validar sesiones contra backend (o expiración offline)
      await Promise.all([this.auth.restaurarSesion(), this.clienteAuth.restaurarSesion()]);
      void this.syncService.reintentar();

      const tieneEmpleado = this.auth.estaAutenticado();
      const tieneCliente = this.clienteAuth.estaAutenticado();

      // Si no hay ninguna sesión activa en el dispositivo -> ir al Login preservando destino si aplica
      if (!tieneEmpleado && !tieneCliente) {
        const urlPendiente = this.pushService.consumirUrlPendiente();
        if (urlPendiente) {
          await this.router.navigateByUrl(
            this.router.createUrlTree(['/login'], { queryParams: { returnUrl: urlPendiente } }),
            { replaceUrl: true },
          );
        } else {
          await this.router.navigateByUrl('/login', { replaceUrl: true });
        }
        return;
      }

      await this.irSegunSesion(tieneEmpleado);
    } catch (e) {
      console.warn('[Startup] Error durante la inicialización:', e);
      await this.router.navigateByUrl('/login', { replaceUrl: true });
    }
  }

  private async irSegunSesion(esEmpleado: boolean): Promise<void> {
    // Si una notificación ya solicitó una URL específica o ya navegamos fuera de '/', respetarla
    const urlNotificacion = this.pushService.consumirUrlPendiente();
    if (urlNotificacion) {
      await this.router.navigateByUrl(urlNotificacion, { replaceUrl: true });
      return;
    }

    if (this.router.url !== '/' && !this.router.url.startsWith('/login')) {
      // Ya estamos en otra página navegada por un evento externo o push notification
      return;
    }

    if (esEmpleado) {
      const ruta = this.auth.tieneRol('ADMINISTRADOR') ? '/home' : '/cajero';
      await this.router.navigateByUrl(ruta, { replaceUrl: true });
    } else {
      await this.router.navigateByUrl('/catalogo', { replaceUrl: true });
    }
  }
}
