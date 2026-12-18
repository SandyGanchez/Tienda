import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Caja } from '../../models/caja';
import { ModalShellComponent } from '../../shared/modal-shell/modal-shell.component';
import { UiSpinnerComponent } from '../../shared/ui/spinner.component';

@Component({
  selector: 'app-pos-corte-modal',
  templateUrl: './pos-corte-modal.component.html',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent, UiSpinnerComponent],
})
export class PosCorteModalComponent {
  @Input() isOpen = false;
  @Input() cargandoCorte = false;
  @Input() resumen: Caja | null = null;
  @Input() efectivoContado: number | null = null;
  @Input() observaciones = '';
  @Input() diferenciaInformativa = 0;
  @Input() cerrando = false;
  @Input() conflictosPendientes = 0;
  @Input() cajeroNombre = '';

  @Output() closed = new EventEmitter<void>();
  @Output() efectivoContadoChange = new EventEmitter<number | null>();
  @Output() observacionesChange = new EventEmitter<string>();
  @Output() resolverConflictos = new EventEmitter<void>();
  @Output() cerrarCaja = new EventEmitter<void>();

  onClosed(): void {
    this.closed.emit();
  }

  onResolverConflictos(): void {
    this.resolverConflictos.emit();
  }

  onCerrar(): void {
    this.cerrarCaja.emit();
  }
}
