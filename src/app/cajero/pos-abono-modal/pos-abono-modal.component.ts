import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ClienteDeudor } from '../../models/fiado';
import { ModalShellComponent } from '../../shared/modal-shell/modal-shell.component';
import { UiSpinnerComponent } from '../../shared/ui/spinner.component';

export type MetodoPagoAbono = 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';

@Component({
  selector: 'app-pos-abono-modal',
  templateUrl: './pos-abono-modal.component.html',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent, UiSpinnerComponent],
})
export class PosAbonoModalComponent {
  @Input() isOpen = false;
  @Input() clienteAbono: ClienteDeudor | null = null;
  @Input() montoAbono: number | null = null;
  @Input() metodoPagoAbono: MetodoPagoAbono = 'EFECTIVO';
  @Input() conceptoAbono = '';
  @Input() guardandoAbono = false;

  @Output() closed = new EventEmitter<void>();
  @Output() montoAbonoChange = new EventEmitter<number | null>();
  @Output() metodoPagoChange = new EventEmitter<MetodoPagoAbono>();
  @Output() conceptoAbonoChange = new EventEmitter<string>();
  @Output() guardar = new EventEmitter<void>();

  onClosed(): void {
    this.closed.emit();
  }

  onLiquidarTotal(): void {
    if (this.clienteAbono) {
      this.montoAbonoChange.emit(Number(this.clienteAbono.saldoDeudor || 0));
    }
  }

  onGuardar(): void {
    this.guardar.emit();
  }
}
