import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AdminShellComponent } from '../shared/admin-shell/admin-shell.component';
import { ClienteShellComponent } from '../cliente-shared/cliente-shell/cliente-shell.component';
import { UiToggleComponent } from '../shared/ui/toggle.component';
import { Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { ClienteAuthService } from '../services/cliente-auth.service';
import { ImagenesService } from '../services/imagenes.service';
import { PushNotificationService } from '../services/push-notification.service';
import { BiometricService } from '../services/biometric.service';
import { ToastService } from '../shared/ui/toast.service';
import { ZonelessRefreshService } from '../services/zoneless-refresh.service';

export interface PerfilUsuario {
  nombre: string;
  apellidos: string;
  correo: string;
  fotoPerfil: string | null;
  rol: string;
  esEmpleado: boolean;
  sucursal?: string | null;
  telefono?: string | null;
  fecha?: string | Date | null;
  etiquetaFecha: string;
}

@Component({
  selector: 'app-perfil',
  templateUrl: './perfil.page.html',
  styleUrls: ['./perfil.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, AdminShellComponent, ClienteShellComponent, UiToggleComponent],
})
export class PerfilPage implements OnInit {
  readonly auth = inject(AuthService);
  readonly clienteAuth = inject(ClienteAuthService);
  readonly imagenes = inject(ImagenesService);
  readonly pushService = inject(PushNotificationService);
  readonly biometric = inject(BiometricService);
  private readonly toastCtrl = inject(ToastService);
  private readonly refresh = inject(ZonelessRefreshService);

  probandoNotificacion = false;
  sincronizandoNotificaciones = false;
  biometricoHabilitado = false;

  async ngOnInit(): Promise<void> {
    this.biometricoHabilitado = this.biometric.habilitado;
    try {
      await this.biometric.inicializar();

      // Si en el navegador ya hay permiso concedido pero aún no hay token cargado, intentar inicializar
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        !this.pushService.tokenActual
      ) {
        await this.pushService.inicializar(true);
      }
    } finally {
      this.refresh.refresh();
    }
  }

  async toggleBiometria(valorDeseado: boolean): Promise<void> {
    if (valorDeseado === this.biometric.habilitado) {
      this.biometricoHabilitado = valorDeseado;
      return;
    }

    try {
      if (valorDeseado) {
        const ok = await this.biometric.setHabilitado(true);
        this.biometricoHabilitado = ok;
        if (ok) {
          await this.mostrarToast('Acceso biométrico activado con éxito en este dispositivo.', 'success');
        } else {
          await this.mostrarToast('No se pudo verificar la biometría o fue cancelada.', 'warning');
        }
      } else {
        await this.biometric.setHabilitado(false);
        this.biometricoHabilitado = false;
        await this.mostrarToast('Acceso biométrico desactivado.', 'warning');
      }
    } finally {
      this.refresh.refresh();
    }
  }

  async probarNotificacion(): Promise<void> {
    if (this.probandoNotificacion) return;
    this.probandoNotificacion = true;
    try {
      const res = await this.pushService.enviarNotificacionPrueba();
      if (res.exitosos > 0) {
        await this.mostrarToast(`Notificación enviada a ${res.exitosos} dispositivo(s).`, 'success');
      } else {
        await this.mostrarToast('El servidor procesó el envío, pero no reportó dispositivos activos.', 'warning');
      }
    } catch (err: any) {
      await this.mostrarToast(err?.message || 'Error al enviar notificación de prueba.', 'danger');
    } finally {
      this.probandoNotificacion = false;
      this.refresh.refresh();
    }
  }

  async reactivarNotificaciones(): Promise<void> {
    if (this.sincronizandoNotificaciones) return;
    this.sincronizandoNotificaciones = true;
    try {
      await this.pushService.inicializar(true);
      if (this.pushService.tokenActual) {
        await this.pushService.sincronizarTokenConBackend();
        await this.mostrarToast('Notificaciones activadas y sincronizadas exitosamente.', 'success');
      } else if (this.pushService.ultimoError) {
        await this.mostrarToast(this.pushService.ultimoError, 'warning', 8000);
      } else {
        await this.mostrarToast('No se pudo obtener el token de notificaciones.', 'warning');
      }
    } catch (err: any) {
      await this.mostrarToast(err?.message || 'Error al sincronizar notificaciones.', 'danger');
    } finally {
      this.sincronizandoNotificaciones = false;
      this.refresh.refresh();
    }
  }

  private async mostrarToast(mensaje: string, color: 'success' | 'warning' | 'danger', duration = 4000): Promise<void> {
    const t = await this.toastCtrl.create({
      message: mensaje,
      duration,
      color,
      position: 'top',
      buttons: [{ text: 'Cerrar', role: 'cancel' }],
    });
    await t.present();
  }

  get esEmpleado(): boolean {
    return this.auth.estaAutenticado();
  }

  get usuario(): PerfilUsuario | null {
    if (this.clienteAuth.sesion?.cliente) {
      const c = this.clienteAuth.sesion.cliente;
      return {
        nombre: c.nombre || '',
        apellidos: [c.apellidoPat, c.apellidoMat].filter(Boolean).join(' ') || '—',
        correo: c.correo || '',
        fotoPerfil: c.fotoPerfil,
        rol: 'CLIENTE',
        esEmpleado: false,
        sucursal: null,
        telefono: null,
        fecha: c.fechaRegistro,
        etiquetaFecha: 'Cliente Desde',
      };
    }
    if (this.auth.sesion?.empleado) {
      const e = this.auth.sesion.empleado;
      return {
        nombre: e.nombreEmp || e.nombre || '',
        apellidos: [e.apellidoPatEmp, e.apellidoMatEmp].filter(Boolean).join(' ') || '—',
        correo: e.correo || '',
        fotoPerfil: e.fotoPerfil,
        rol: e.cargo || 'EMPLEADO',
        esEmpleado: true,
        sucursal: e.nombreSuc,
        telefono: e.telefono,
        fecha: e.fechaIngreso,
        etiquetaFecha: 'Fecha de Ingreso',
      };
    }
    return null;
  }

  foto(ruta: string | null | undefined): string | null {
    return this.imagenes.resolver(ruta);
  }

  onFotoError(ruta: string | null | undefined): void {
    if (ruta) {
      this.imagenes.marcarFallida(ruta);
    }
  }

  async logout(): Promise<void> {
    try {
      if (this.auth.estaAutenticado()) {
        await this.auth.logout();
      } else if (this.clienteAuth.estaAutenticado()) {
        await this.clienteAuth.logout();
      }
    } finally {
      this.refresh.refresh();
    }
  }
}
