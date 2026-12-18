import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MovimientoCaja, TipoMovimiento } from '../../models/caja';
import { ModalShellComponent } from '../../shared/modal-shell/modal-shell.component';

@Component({
  selector: 'app-pos-movimiento-modal',
  templateUrl: './pos-movimiento-modal.component.html',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent],
})
export class PosMovimientoModalComponent {
  @Input() isOpen = false;
  @Input() movimientos: MovimientoCaja[] = [];
  @Input() tipoMovimiento: TipoMovimiento = 'INGRESO';
  @Input() montoMovimiento: number | null = null;
  @Input() conceptoMovimiento = '';

  @Output() closed = new EventEmitter<void>();
  @Output() tipoSeleccionado = new EventEmitter<TipoMovimiento>();
  @Output() montoMovimientoChange = new EventEmitter<number | null>();
  @Output() conceptoMovimientoChange = new EventEmitter<string>();
  @Output() registrar = new EventEmitter<void>();

  onClosed(): void {
    this.closed.emit();
  }

  setTipo(tipo: TipoMovimiento): void {
    this.tipoSeleccionado.emit(tipo);
  }

  sumarMonto(monto: number): void {
    this.montoMovimientoChange.emit((this.montoMovimiento || 0) + monto);
  }

  setConcepto(concepto: string): void {
    this.conceptoMovimientoChange.emit(concepto);
  }

  onRegistrar(): void {
    this.registrar.emit();
  }
}
