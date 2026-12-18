import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ItemVenta } from '../../models/venta';
import { ClienteDeudor } from '../../models/fiado';
import { CustomSelectComponent } from '../../shared/custom-select/custom-select.component';

@Component({
  selector: 'app-pos-ticket',
  templateUrl: './pos-ticket.component.html',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomSelectComponent],
})
export class PosTicketComponent {
  @Input() carrito: ItemVenta[] = [];
  @Input() montoNotaAdicional: number | null = null;
  @Input() notaAdicional = '';
  @Input() cantidadArticulos = 0;
  @Input() total = 0;
  @Input() clienteFiadoSeleccionado: ClienteDeudor | null = null;
  @Input() opcionesClientesFiado: { id: string; label: string; nombre: string }[] = [];
  @Input() clienteFiadoSeleccionadoId: string | null = null;
  @Input() esVentaFiada = false;

  @Output() notaAdicionalChange = new EventEmitter<string>();
  @Output() montoNotaAdicionalChange = new EventEmitter<number | null>();
  @Output() limpiar = new EventEmitter<void>();
  @Output() decrementar = new EventEmitter<ItemVenta>();
  @Output() incrementar = new EventEmitter<ItemVenta>();
  @Output() eliminar = new EventEmitter<ItemVenta>();
  @Output() nuevoCliente = new EventEmitter<string | undefined>();
  @Output() clienteSeleccionadoChange = new EventEmitter<string | null>();
  @Output() abrirAbono = new EventEmitter<ClienteDeudor>();
  @Output() toggleFiar = new EventEmitter<void>();
  @Output() cobrar = new EventEmitter<void>();

  onLimpiar(): void {
    this.limpiar.emit();
  }

  onDecrementar(item: ItemVenta): void {
    this.decrementar.emit(item);
  }

  onIncrementar(item: ItemVenta): void {
    this.incrementar.emit(item);
  }

  onEliminar(item: ItemVenta): void {
    this.eliminar.emit(item);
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

  onToggleFiar(): void {
    this.toggleFiar.emit();
  }

  onCobrar(): void {
    this.cobrar.emit();
  }
}
