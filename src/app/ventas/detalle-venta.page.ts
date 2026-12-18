import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AdminShellComponent } from '../shared/admin-shell/admin-shell.component';
import { ModalShellComponent } from '../shared/modal-shell/modal-shell.component';
import { UiSpinnerComponent } from '../shared/ui/spinner.component';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { VentaDetalle } from '../models/venta';
import { AuthService } from '../services/auth.service';
import { DialogService } from '../services/dialog.service';
import { ImagenesService } from '../services/imagenes.service';
import { TicketService } from '../services/ticket.service';
import { VentaService } from '../services/venta.service';
import { ToastService } from '../shared/ui/toast.service';
@Component({
  selector: 'app-detalle-venta',
  templateUrl: './detalle-venta.page.html',
  styleUrls: ['./ventas.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, AdminShellComponent, ModalShellComponent, UiSpinnerComponent],
})
export class DetalleVentaPage implements OnInit {
  readonly auth = inject(AuthService);
  readonly ticket = inject(TicketService);
  venta: VentaDetalle | null = null;
  cargando = true;
  mostrarCancelacion = false;
  cancelandoVenta = false;
  motivoCancelacion = '';
  private route = inject(ActivatedRoute);
  private api = inject(VentaService);
  private imagenes = inject(ImagenesService);
  private toast = inject(ToastService);
  private dialog = inject(DialogService);
  ngOnInit(): void {
    void this.cargar();
  }
  async cargar(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      await this.feedback('Venta no encontrada.', 'danger');
      return;
    }
    this.cargando = true;
    try {
      this.venta = await firstValueFrom(this.api.detalle(id));
    } catch (error) {
      await this.feedback(
        error instanceof HttpErrorResponse && error.status === 404
          ? 'Venta no encontrada.'
          : 'No fue posible consultar el detalle.',
        'danger',
      );
    } finally {
      this.cargando = false;
    }
  }
  abrirCancelacion(): void {
    this.motivoCancelacion = '';
    this.mostrarCancelacion = true;
  }
  async cancelar(): Promise<void> {
    if (!this.venta || this.cancelandoVenta) return;
    const motivo = this.motivoCancelacion.trim();
    if (motivo.length < 3 || motivo.length > 255) {
      await this.feedback('El motivo debe tener entre 3 y 255 caracteres.', 'warning');
      return;
    }
    this.cancelandoVenta = true;
    try {
      await firstValueFrom(this.api.cancelarVenta(this.venta.id, motivo));
      this.mostrarCancelacion = false;
      await this.cargar();
      await this.feedback('Venta cancelada. El inventario fue actualizado.', 'success');
    } catch (error) {
      await this.feedback(
        error instanceof HttpErrorResponse && error.error?.message
          ? error.error.message
          : 'No fue posible cancelar la venta.',
        'danger',
      );
    } finally {
      this.cancelandoVenta = false;
    }
  }
  async descargar(): Promise<void> {
    if (this.venta)
      try {
        await this.ticket.descargar(this.venta);
        await this.feedback('Comprobante generado.', 'success');
      } catch {
        await this.feedback('No fue posible generar el PDF.', 'danger');
      }
  }
  async compartir(): Promise<void> {
    if (this.venta)
      try {
        await this.ticket.compartir(this.venta);
      } catch {
        await this.feedback('No fue posible compartir el comprobante.', 'danger');
      }
  }
  async enviarWhatsApp(): Promise<void> {
    if (!this.venta) return;
    const telefono = await this.dialog.prompt({
      title: 'Enviar Ticket por WhatsApp',
      message:
        'Ingresa el número celular del cliente (10 dígitos) o presiona Enviar para elegir el contacto en WhatsApp:',
      placeholder: 'Ej. 7771234567 (opcional)',
      confirmText: 'Abrir WhatsApp',
      cancelText: 'Cancelar',
      type: 'info',
      icon: 'chat',
    });

    if (telefono !== null) {
      await this.ticket.compartirPorWhatsApp(this.venta, telefono);
      await this.feedback('Abriendo WhatsApp con el ticket...', 'success');
    }
  }
  imagen(ruta: string | null): string | null {
    return this.imagenes.resolver(ruta);
  }
  formatearFolio(id: string | null | undefined): string {
    if (!id) return '---';
    const limpio = id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return limpio.length > 8 ? limpio.substring(0, 8) : limpio;
  }
  obtenerNombreCajero(cajero: any): string {
    if (!cajero) return '---';
    if (typeof cajero === 'string') return cajero;
    return cajero.nombre || '---';
  }
  private async feedback(message: string, color: 'success' | 'danger' | 'warning'): Promise<void> {
    const aviso = await this.toast.create({ message, color, duration: 3200, position: 'top' });
    await aviso.present();
  }
}
