import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ClienteAdmin } from '../models/cliente';
import { CrearClienteRapidoDto } from '../models/fiado';
import { ClientesService } from '../services/clientes.service';
import { DialogService } from '../services/dialog.service';
import { ImagenesService } from '../services/imagenes.service';
import { AdminShellComponent } from '../shared/admin-shell/admin-shell.component';
import { ClienteModalComponent } from '../shared/cliente-modal/cliente-modal.component';
import { ToastService } from '../shared/ui/toast.service';

type FiltroClientes = 'todos' | 'activos' | 'inactivos' | 'con-deuda';

@Component({
  selector: 'app-clientes',
  templateUrl: './clientes.page.html',
  styleUrls: ['./clientes.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, AdminShellComponent, ClienteModalComponent],
})
export class ClientesPage implements OnInit {
  private readonly api = inject(ClientesService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);
  readonly imagenes = inject(ImagenesService);

  clientes: ClienteAdmin[] = [];
  cargando = true;
  errorCarga = false;

  busqueda = '';
  filtro: FiltroClientes = 'todos';

  modal = false;
  guardando = false;
  editando: ClienteAdmin | null = null;
  cambiandoEstadoId: string | null = null;

  ngOnInit(): void {
    void this.cargarClientes();
  }

  async cargarClientes(): Promise<void> {
    this.cargando = true;
    this.errorCarga = false;
    try {
      const clientes = await firstValueFrom(this.api.listar());
      this.clientes = this.ordenarClientes(clientes);
    } catch {
      this.errorCarga = true;
    } finally {
      this.cargando = false;
    }
  }

  resolverFoto(foto: string | null | undefined): string | null {
    return this.imagenes.resolver(foto);
  }

  onFotoError(foto: string | null | undefined): void {
    if (foto) {
      this.imagenes.marcarFallida(foto);
    }
  }

  iniciales(cliente: ClienteAdmin): string {
    const partes = (cliente.nombreCompleto || cliente.nombre || '').trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return '?';
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[1][0]).toUpperCase();
  }

  moneda(valor: number | null | undefined): string {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
    }).format(Number(valor || 0));
  }

  get totalClientes(): number {
    return this.clientes.length;
  }

  get clientesActivos(): number {
    return this.clientes.filter((cliente) => cliente.estado).length;
  }

  get clientesInactivos(): number {
    return this.clientes.filter((cliente) => !cliente.estado).length;
  }

  get clientesConAdeudo(): number {
    return this.clientes.filter((cliente) => Number(cliente.saldoDeudor || 0) > 0).length;
  }

  get filtrosActivos(): boolean {
    return this.filtro !== 'todos' || this.busqueda.trim().length > 0;
  }

  get filtrados(): ClienteAdmin[] {
    const tokens = this.normalizar(this.busqueda).split(/\s+/).filter(Boolean);

    return this.clientes.filter((cliente) => {
      if (this.filtro === 'activos' && !cliente.estado) return false;
      if (this.filtro === 'inactivos' && cliente.estado) return false;
      if (this.filtro === 'con-deuda' && Number(cliente.saldoDeudor || 0) <= 0) return false;

      if (!tokens.length) return true;

      const texto = this.normalizar(
        [
          cliente.nombreCompleto,
          cliente.nombre,
          cliente.apellidoPat,
          cliente.apellidoMat,
          cliente.telefono,
          cliente.correo,
          cliente.direccion,
          cliente.notas,
        ]
          .filter(Boolean)
          .join(' '),
      );
      return tokens.every((token) => texto.includes(token));
    });
  }

  seleccionarFiltro(filtro: FiltroClientes): void {
    this.filtro = filtro;
  }

  limpiarFiltros(): void {
    this.busqueda = '';
    this.filtro = 'todos';
  }

  nuevo(): void {
    this.editando = null;
    this.modal = true;
  }

  editar(cliente: ClienteAdmin): void {
    this.editando = cliente;
    this.modal = true;
  }

  cerrarModal(): void {
    if (this.guardando) return;
    this.modal = false;
    this.editando = null;
  }

  async guardar(dto: CrearClienteRapidoDto): Promise<void> {
    if (this.guardando) return;

    const esEdicion = Boolean(this.editando?.id);
    this.guardando = true;

    try {
      let guardado: ClienteAdmin;
      if (esEdicion && this.editando?.id) {
        const payload: CrearClienteRapidoDto = { ...dto };
        delete payload.deudaInicial;
        guardado = await firstValueFrom(this.api.actualizar(this.editando.id, payload));
      } else {
        guardado = await firstValueFrom(this.api.crear(dto));
      }

      this.clientes = this.ordenarClientes(this.upsert(guardado));
      this.modal = false;
      this.editando = null;
      await this.feedback(
        esEdicion ? 'Cliente actualizado correctamente.' : 'Cliente registrado correctamente.',
        'success',
      );
    } catch (error) {
      await this.feedback(this.mensajeError(error, 'No pudimos guardar el cliente.'), 'danger');
    } finally {
      this.guardando = false;
    }
  }

  async cambiarEstado(cliente: ClienteAdmin): Promise<void> {
    if (!cliente.id || this.cambiandoEstadoId) return;

    const activo = cliente.estado;
    const accion = activo ? 'Desactivar' : 'Activar';
    const confirmado = await this.dialog.confirm({
      title: `${accion} cliente`,
      message: activo
        ? `¿Estás seguro de desactivar a "${cliente.nombreCompleto}"? Conservará su historial de fiados, pero ya no aparecerá como cliente activo.`
        : `¿Deseas activar a "${cliente.nombreCompleto}"? Se habilitará nuevamente en el directorio de clientes.`,
      type: activo ? 'danger' : 'success',
      icon: activo ? 'pause_circle' : 'check_circle',
      confirmText: accion,
      cancelText: 'Cancelar',
    });

    if (!confirmado) return;

    this.cambiandoEstadoId = cliente.id;
    try {
      const actualizado = await firstValueFrom(this.api.cambiarEstado(cliente.id, !activo));
      this.clientes = this.ordenarClientes(this.upsert(actualizado));
      await this.feedback(actualizado.estado ? 'Cliente activado con éxito.' : 'Cliente desactivado.', 'success');
    } catch (error) {
      await this.feedback(this.mensajeError(error, 'No pudimos cambiar el estado del cliente.'), 'danger');
    } finally {
      this.cambiandoEstadoId = null;
    }
  }

  trackById(_index: number, cliente: ClienteAdmin): string {
    return cliente.id || `${cliente.nombreCompleto}-${cliente.telefono}`;
  }

  private normalizar(valor: string | null | undefined): string {
    return (valor || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es-MX')
      .trim();
  }

  private ordenarClientes(clientes: ClienteAdmin[]): ClienteAdmin[] {
    return [...(clientes || [])].sort((a, b) =>
      (a.nombreCompleto || '').localeCompare(b.nombreCompleto || '', 'es', { sensitivity: 'base' }),
    );
  }

  private upsert(guardado: ClienteAdmin): ClienteAdmin[] {
    const existe = this.clientes.some((item) => item.id === guardado.id);
    if (existe) {
      return this.clientes.map((item) => (item.id === guardado.id ? guardado : item));
    }
    return [...this.clientes, guardado];
  }

  private mensajeError(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string' && error.error.message.trim()) {
      return error.error.message;
    }
    return fallback;
  }

  private async feedback(message: string, color: 'success' | 'danger' | 'warning'): Promise<void> {
    const toast = await this.toast.create({
      message,
      color,
      duration: 3000,
      position: 'top',
    });
    await toast.present();
  }
}
