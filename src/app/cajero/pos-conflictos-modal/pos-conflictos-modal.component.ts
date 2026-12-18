import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ModalShellComponent } from '../../shared/modal-shell/modal-shell.component';
import { UiSpinnerComponent } from '../../shared/ui/spinner.component';

export interface ConflictoSyncItem {
  id: string;
  tipo: string;
  uuid: string;
  payloadParsed: any;
  error: string | null;
}

@Component({
  selector: 'app-pos-conflictos-modal',
  templateUrl: './pos-conflictos-modal.component.html',
  standalone: true,
  imports: [CommonModule, ModalShellComponent, UiSpinnerComponent],
})
export class PosConflictosModalComponent {
  @Input() isOpen = false;
  @Input() conflictos: ConflictoSyncItem[] = [];
  @Input() procesandoUuid: string | null = null;

  @Output() closed = new EventEmitter<void>();
  @Output() descartar = new EventEmitter<string>();
  @Output() forzar = new EventEmitter<string>();

  onClosed(): void {
    this.closed.emit();
  }

  onDescartar(uuid: string): void {
    this.descartar.emit(uuid);
  }

  onForzar(uuid: string): void {
    this.forzar.emit(uuid);
  }
}
