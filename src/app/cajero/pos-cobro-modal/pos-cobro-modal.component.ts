import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ClienteDeudor } from '../../models/fiado';
import { MetodoPago } from '../../models/venta';
import { CustomSelectComponent } from '../../shared/custom-select/custom-select.component';
import { ModalShellComponent } from '../../shared/modal-shell/modal-shell.component';
import { UiSpinnerComponent } from '../../shared/ui/spinner.component';

@Component({
  selector: 'app-pos-cobro-modal',
  templateUrl: './pos-cobro-modal.component.html',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent, CustomSelectComponent, UiSpinnerComponent],
})
export class PosCobroModalComponent {
  @Input() isOpen = false;
  @Input() total = 0;
  @Input() procesandoVenta = false;
  @Input() metodoPago: MetodoPago = 'EFECTIVO';
  @Input() clienteFiadoSeleccionado: ClienteDeudor | null = null;
  @Input() opcionesClientesFiado: { id: string; label: string; nombre: string }[] = [];
  @Input() clienteFiadoSeleccionadoId: string | null = null;
  @Input() montoRecibido: number | null = null;
  @Input() notaAdicional = '';
  @Input() montoNotaAdicional: number | null = null;
  @Input() puedeCobrar = false;

  @Output() closed = new EventEmitter<void>();
  @Output() metodoSeleccionado = new EventEmitter<MetodoPago>();
  @Output() nuevoCliente = new EventEmitter<string | undefined>();
  @Output() clienteSeleccionadoChange = new EventEmitter<string | null>();
  @Output() abrirAbono = new EventEmitter<ClienteDeudor>();
  @Output() montoRecibidoChange = new EventEmitter<number | null>();
  @Output() notaAdicionalChange = new EventEmitter<string>();
  @Output() montoNotaAdicionalChange = new EventEmitter<number | null>();
  @Output() cobrar = new EventEmitter<void>();

  onClosed(): void {
    this.closed.emit();
  }

  onMetodo(metodo: MetodoPago): void {
    this.metodoSeleccionado.emit(metodo);
  }

  onNuevoCliente(sugerencia?: string): void {
    this.nuevoCliente.emit(sugerencia);
  }

  onClienteSeleccionadoChange(id: string | null): void {
    this.clienteSeleccionadoChange.emit(id);
  }

  onAbrirAbono(cliente: ClienteDeudor): void {
    this.abrirAbono.emit(cliente);
  }

  onCobrar(): void {
    this.cobrar.emit();
  }
}
