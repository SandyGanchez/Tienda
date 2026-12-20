import { CommonModule } from '@angular/common';
import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ClienteAdmin } from '../../models/cliente';
import { CrearClienteRapidoDto } from '../../models/fiado';
import { ModalShellComponent } from '../modal-shell/modal-shell.component';
import { UiSpinnerComponent } from '../ui/spinner.component';

const CORREO_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-cliente-modal',
  templateUrl: './cliente-modal.component.html',
  styleUrls: ['./cliente-modal.component.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent, UiSpinnerComponent],
})
export class ClienteModalComponent implements OnChanges {
  @ViewChild('nombreInput') nombreInput?: ElementRef<HTMLInputElement>;

  @Input() isOpen = false;
  @Input() sugerenciaNombre = '';
  @Input() saving = false;
  @Input() clienteEditar: ClienteAdmin | null = null;
  @Input() submitLabel = '';

  @Output() saved = new EventEmitter<CrearClienteRapidoDto>();
  @Output() cancelled = new EventEmitter<void>();

  form: CrearClienteRapidoDto = this.formularioVacio();

  errorNombre = '';
  errorTelefono = '';
  errorCorreo = '';
  errorLimite = '';
  errorDeuda = '';

  get esEdicion(): boolean {
    return Boolean(this.clienteEditar?.id);
  }

  get titulo(): string {
    return this.esEdicion ? 'Editar cliente' : 'Registrar Nuevo Cliente';
  }

  get subtitulo(): string {
    return this.esEdicion
      ? 'Actualiza los datos de contacto y crédito del cliente'
      : 'Completa los datos para su cuenta de fiado y contacto';
  }

  get textoGuardar(): string {
    if (this.saving) return 'Guardando...';
    const custom = (this.submitLabel || '').trim();
    if (custom) return custom;
    return this.esEdicion ? 'Guardar cambios' : 'Guardar y Seleccionar';
  }

  ngOnChanges(changes: SimpleChanges): void {
    const seAbrio = Boolean(changes['isOpen']?.currentValue) && !changes['isOpen']?.previousValue;
    const cambioCliente = Boolean(changes['clienteEditar']) && this.isOpen;
    if (seAbrio || cambioCliente) {
      this.cargarFormulario();
    }
  }

  private formularioVacio(): CrearClienteRapidoDto {
    return {
      nombreCliente: '',
      apellidoPatCliente: '',
      apellidoMatCliente: '',
      telefono: '',
      correoCliente: '',
      limiteCredito: null,
      deudaInicial: null,
      direccion: '',
      notas: '',
    };
  }

  private limpiarErrores(): void {
    this.errorNombre = '';
    this.errorTelefono = '';
    this.errorCorreo = '';
    this.errorLimite = '';
    this.errorDeuda = '';
  }

  private cargarFormulario(): void {
    this.limpiarErrores();

    if (this.esEdicion && this.clienteEditar) {
      this.form = {
        nombreCliente: this.clienteEditar.nombre || '',
        apellidoPatCliente: this.clienteEditar.apellidoPat || '',
        apellidoMatCliente: this.clienteEditar.apellidoMat || '',
        telefono: this.clienteEditar.telefono || '',
        correoCliente: this.clienteEditar.correo || '',
        limiteCredito: this.clienteEditar.limiteCredito,
        deudaInicial: null,
        direccion: this.clienteEditar.direccion || '',
        notas: this.clienteEditar.notas || '',
      };
      return;
    }

    let nombreSugerido = (this.sugerenciaNombre || '').trim();
    let apPaterno = '';
    let apMaterno = '';

    if (nombreSugerido) {
      const partes = nombreSugerido.split(' ').filter(Boolean);
      if (partes.length === 1) {
        nombreSugerido = partes[0];
      } else if (partes.length === 2) {
        nombreSugerido = partes[0];
        apPaterno = partes[1];
      } else if (partes.length >= 3) {
        nombreSugerido = partes.slice(0, partes.length - 2).join(' ');
        apPaterno = partes[partes.length - 2];
        apMaterno = partes[partes.length - 1];
      }
    }

    this.form = {
      ...this.formularioVacio(),
      nombreCliente: nombreSugerido,
      apellidoPatCliente: apPaterno,
      apellidoMatCliente: apMaterno,
    };
  }

  moneda(valor: number | null | undefined): string {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
    }).format(Number(valor || 0));
  }

  onModalPresented(): void {
    setTimeout(() => {
      this.nombreInput?.nativeElement?.focus();
    }, 80);
  }

  private montoOpcional(valor: number | string | null | undefined): { ok: boolean; value: number | null } {
    if (valor === null || valor === undefined || valor === '') return { ok: true, value: null };
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero < 0) return { ok: false, value: null };
    return { ok: true, value: Math.round(numero * 100) / 100 };
  }

  onSave(): void {
    if (this.saving) return;

    this.limpiarErrores();
    const nombreLimpio = (this.form.nombreCliente || '').trim();
    const telLimpio = (this.form.telefono || '').replace(/[^0-9]/g, '');
    const correoLimpio = (this.form.correoCliente || '').trim();

    let valido = true;

    if (nombreLimpio.length < 2) {
      this.errorNombre = 'El nombre debe tener al menos 2 letras.';
      valido = false;
    }

    if (telLimpio.length < 10) {
      this.errorTelefono = 'El teléfono / WhatsApp debe tener 10 dígitos.';
      valido = false;
    }

    if (correoLimpio && !CORREO_REGEX.test(correoLimpio)) {
      this.errorCorreo = 'Ingresa un correo electrónico válido.';
      valido = false;
    }

    const limite = this.montoOpcional(this.form.limiteCredito);
    if (!limite.ok) {
      this.errorLimite = 'El límite debe ser un número mayor o igual a cero.';
      valido = false;
    }

    const deuda = this.montoOpcional(this.form.deudaInicial);
    if (!this.esEdicion && !deuda.ok) {
      this.errorDeuda = 'La deuda inicial debe ser un número mayor o igual a cero.';
      valido = false;
    }

    if (!valido) return;

    const payload: CrearClienteRapidoDto = {
      nombreCliente: nombreLimpio,
      apellidoPatCliente: (this.form.apellidoPatCliente || '').trim() || undefined,
      apellidoMatCliente: (this.form.apellidoMatCliente || '').trim() || undefined,
      telefono: telLimpio,
      correoCliente: correoLimpio || undefined,
      limiteCredito: limite.value,
      direccion: (this.form.direccion || '').trim() || undefined,
      notas: (this.form.notas || '').trim() || undefined,
    };

    if (!this.esEdicion) {
      payload.deudaInicial = deuda.value !== null && deuda.value > 0 ? deuda.value : undefined;
    }

    this.saved.emit(payload);
  }

  onCancel(): void {
    if (this.saving) return;
    this.cancelled.emit();
  }
}
