import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AdminShellComponent } from '../shared/admin-shell/admin-shell.component';
import { ProductCardComponent } from '../shared/product-card/product-card.component';
import { ClienteModalComponent } from '../shared/cliente-modal/cliente-modal.component';
import { UiSpinnerComponent } from '../shared/ui/spinner.component';
import { PosTicketComponent } from './pos-ticket/pos-ticket.component';
import { PosCobroModalComponent } from './pos-cobro-modal/pos-cobro-modal.component';
import { PosMovimientoModalComponent } from './pos-movimiento-modal/pos-movimiento-modal.component';
import { PosCorteModalComponent } from './pos-corte-modal/pos-corte-modal.component';
import { PosAbonoModalComponent } from './pos-abono-modal/pos-abono-modal.component';
import { PosConflictosModalComponent } from './pos-conflictos-modal/pos-conflictos-modal.component';
import { PosScannerService, PosScanResult } from './pos-scanner.service';
import { HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';

import { firstValueFrom } from 'rxjs';

import { Caja, MovimientoCaja, TipoMovimiento } from '../models/caja';

import { ItemVenta, MetodoPago, ProductoPos, VentaRegistrada } from '../models/venta';

import { AuthService } from '../services/auth.service';
import { CajaService } from '../services/caja.service';
import { ImagenesService } from '../services/imagenes.service';
import { SqliteService } from '../services/sqlite.service';
import { SyncService } from '../services/sync.service';
import { VentaService } from '../services/venta.service';
import { DialogService } from '../services/dialog.service';
import { TicketService } from '../services/ticket.service';
import { ZonelessRefreshService } from '../services/zoneless-refresh.service';
import { FiadoService } from '../services/fiado.service';
import { ClienteDeudor, CrearClienteRapidoDto } from '../models/fiado';
import { ToastService } from '../shared/ui/toast.service';
import {
  agregarProductoAlCarrito,
  calcularCambioVenta,
  calcularCantidadArticulosVenta,
  calcularTotalVenta,
  decrementarItemEnCarrito,
  eliminarItemDelCarrito,
  incrementarItemEnCarrito,
} from './pos-cart';

@Component({
  selector: 'app-cajero',
  templateUrl: './cajero.page.html',
  styleUrls: ['./cajero.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    AdminShellComponent,
    ProductCardComponent,
    ClienteModalComponent,
    UiSpinnerComponent,
    PosTicketComponent,
    PosCobroModalComponent,
    PosMovimientoModalComponent,
    PosCorteModalComponent,
    PosAbonoModalComponent,
    PosConflictosModalComponent,
  ],
})
export class CajeroPage implements OnInit, AfterViewInit, OnDestroy {
  /* =========================================
     REFERENCIAS
  ========================================= */

  @ViewChild('lector')
  lector?: ElementRef<HTMLInputElement>;

  cargandoCorte = false;

  /* =========================================
     SERVICIOS
  ========================================= */

  readonly auth = inject(AuthService);
  readonly sync = inject(SyncService);
  readonly ticket = inject(TicketService);

  private readonly sqlite = inject(SqliteService);
  private readonly ventas = inject(VentaService);
  private readonly cajas = inject(CajaService);
  private readonly imagenes = inject(ImagenesService);
  private readonly scanner = inject(PosScannerService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly refresh = inject(ZonelessRefreshService);
  private readonly fiadoService = inject(FiadoService);

  /* =========================================
     DATOS GENERALES
  ========================================= */

  readonly fechaActual = new Date();

  productos: ProductoPos[] = [];

  carrito: ItemVenta[] = [];

  notaAdicional = '';

  montoNotaAdicional: number | null = null;

  ticketVisible = false;

  private observerTicket?: IntersectionObserver;

  busqueda = '';

  metodoPago: MetodoPago = 'EFECTIVO';

  montoRecibido: number | null = null;

  clientesFiado: ClienteDeudor[] = [];

  clientesFiadoSugeridos: ClienteDeudor[] = [];

  clienteFiadoSeleccionado: ClienteDeudor | null = null;

  clienteFiadoSeleccionadoId: string | null = null;

  busquedaClienteFiado = '';

  esVentaFiada = false;

  mostrarModalClienteRapido = false;

  sugerenciaNombreCliente = '';

  guardandoClienteRapido = false;

  // Modal Abono en POS
  mostrarModalAbono = false;

  clienteAbono: ClienteDeudor | null = null;

  montoAbono: number | null = null;

  metodoPagoAbono: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA' = 'EFECTIVO';

  conceptoAbono = '';

  guardandoAbono = false;

  get opcionesClientesFiado(): { id: string; label: string; nombre: string }[] {
    return this.clientesFiado.map((c) => ({
      id: String(c.id || c.idCliente),
      label: `${c.nombreCompleto || c.nombre}${c.telefono ? ' · ' + c.telefono : ''}${c.saldoDeudor > 0 ? ' (Debe ' + this.moneda(c.saldoDeudor) + ')' : ' (Al corriente)'}`,
      nombre: c.nombreCompleto || c.nombre,
    }));
  }

  /* =========================================
     ESTADOS DEL POS
  ========================================= */

  cargando = true;

  cargandoProductos = true;

  leyendoCodigo = false;

  procesandoVenta = false;

  /* =========================================
     CAJA
  ========================================= */

  caja: Caja | null = null;

  fondoInicial: number | null = null;

  abriendo = false;

  ultimaCaja: Caja | null = null;

  /* =========================================
     MOVIMIENTOS
  ========================================= */

  mostrarMovimiento = false;

  // NUEVO MODAL DE COBRO
  mostrarModalCobro = false;

  tipoMovimiento: TipoMovimiento = 'INGRESO';

  montoMovimiento: number | null = null;

  conceptoMovimiento = '';

  movimientos: MovimientoCaja[] = [];

  /* =========================================
     CORTE
  ========================================= */

  mostrarCorte = false;

  resumen: Caja | null = null;

  efectivoContado: number | null = null;

  observaciones = '';

  cerrando = false;

  /* =========================================
     CONFLICTOS DE SINCRONIZACIÓN
  ========================================= */

  mostrarModalConflictos = false;

  conflictosLista: Array<{
    id: string;
    tipo: string;
    uuid: string;
    payloadParsed: any;
    error: string | null;
  }> = [];

  procesandoConflictoUuid: string | null = null;

  /* =========================================
     INICIO
  ========================================= */

  ngOnInit(): void {
    void this.iniciar();
    this.scanner.precargarModuloEscaner();
    this.iniciarObservadorTicket();
  }

  ngAfterViewInit(): void {
    this.iniciarObservadorTicket();
  }

  ngOnDestroy(): void {
    this.observerTicket?.disconnect();
  }

  iniciarObservadorTicket(): void {
    if (typeof IntersectionObserver === 'undefined') return;
    this.observerTicket?.disconnect();

    setTimeout(() => {
      const ticketEl = document.getElementById('resumenVenta');
      if (ticketEl) {
        this.observerTicket = new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            // Si el ticket es visible en el viewport (al menos un 10%), ocultamos la barra flotante "Ver Ticket"
            this.ticketVisible = Boolean(entry && entry.isIntersecting && entry.intersectionRatio > 0.05);
            this.cdr.markForCheck();
          },
          { threshold: [0, 0.05, 0.1, 0.25, 0.5] },
        );
        this.observerTicket.observe(ticketEl);
      }
    }, 400);
  }

  private async iniciar(): Promise<void> {
    this.cargando = true;
    this.ultimaCaja = null;

    try {
      const respuesta = await firstValueFrom(this.cajas.actual());

      this.caja = respuesta.caja;

      /*
       * Si la caja existe en servidor,
       * guardamos/actualizamos la copia local de forma segura.
       */
      if (this.caja && this.sqlite.disponible) {
        try {
          await this.sqlite.guardarCajaLocal(this.caja, 'SINCRONIZADA');
        } catch (err) {
          console.warn('[Cajero] No se pudo guardar caja local en SQLite:', err);
        }
      }
    } catch {
      /*
       * Si no existe conexión,
       * intentamos recuperar la caja local.
       */

      const idEmpleado = this.auth.sesion?.empleado.id;

      if (idEmpleado && this.sqlite.disponible) {
        this.caja = (await this.sqlite.cajaLocalAbierta(idEmpleado)) as unknown as Caja | null;
      }
    }

    if (this.caja) {
      await Promise.all([this.cargarProductos(), this.cargarMovimientos(), this.cargarClientesFiado()]);

      this.enfocar();
    }

    this.cargando = false;
    this.refresh.refresh();
  }

  /* =========================================
     PRODUCTOS FILTRADOS
  ========================================= */

  get resultados(): ProductoPos[] {
    const termino = this.normalizar(this.busqueda);

    const productosFiltrados = termino
      ? this.productos.filter((producto) =>
          [producto.nombre, producto.codigoQR, producto.sku].some((valor) => this.normalizar(valor).includes(termino)),
        )
      : this.productos;

    return productosFiltrados.slice(0, 40);
  }

  /* =========================================
     CANTIDAD DE ARTÍCULOS
  ========================================= */

  get cantidadArticulos(): number {
    return calcularCantidadArticulosVenta(this.carrito, this.montoNotaAdicional);
  }

  /* =========================================
     TOTAL
  ========================================= */

  get total(): number {
    return calcularTotalVenta(this.carrito, this.montoNotaAdicional);
  }

  /* =========================================
     CAMBIO
  ========================================= */

  get cambio(): number {
    return calcularCambioVenta(this.metodoPago, this.montoRecibido, this.total);
  }

  /* =========================================
     VALIDACIÓN PARA COBRAR
  ========================================= */

  get puedeCobrar(): boolean {
    const tieneProductos = this.carrito.length > 0;
    const tieneExtra = Number(this.montoNotaAdicional || 0) > 0;
    if (this.metodoPago === 'FIADO') {
      return Boolean(
        this.caja && (tieneProductos || tieneExtra) && !this.procesandoVenta && this.clienteFiadoSeleccionado,
      );
    }
    return Boolean(
      this.caja &&
      (tieneProductos || tieneExtra) &&
      !this.procesandoVenta &&
      (this.metodoPago !== 'EFECTIVO' || (this.montoRecibido !== null && Number(this.montoRecibido) >= this.total)),
    );
  }

  /* =========================================
     DIFERENCIA DE CORTE
  ========================================= */

  get diferenciaInformativa(): number {
    return Number(this.efectivoContado || 0) - Number(this.resumen?.efectivoEsperado || 0);
  }

  /* =========================================
     ABRIR CAJA
  ========================================= */

  async abrirCaja(): Promise<void> {
    if (this.abriendo || this.fondoInicial === null || this.fondoInicial < 0) {
      return;
    }

    this.abriendo = true;

    const uuidSesionCaja = crypto.randomUUID();

    const empleado = this.auth.sesion?.empleado;

    try {
      this.caja = await firstValueFrom(this.cajas.abrir(uuidSesionCaja, Number(this.fondoInicial)));
      if (this.caja) {
        this.caja.uuidSesionCaja = this.caja.uuidSesionCaja || uuidSesionCaja;
      }

      if (this.caja && this.sqlite.disponible) {
        try {
          await this.sqlite.guardarCajaLocal(this.caja, 'SINCRONIZADA');
        } catch (err) {
          console.warn('[Cajero] Advertencia guardando caja local en SQLite:', err);
        }
      }
    } catch (error) {
      /*
       * Si el servidor reporta que ya existe una caja abierta (409),
       * recuperamos la sesión abierta automáticamente sin bloquear al usuario.
       */
      if (error instanceof HttpErrorResponse && error.status === 409) {
        try {
          const resp = await firstValueFrom(this.cajas.actual());
          if (resp.caja) {
            this.caja = resp.caja;
            this.caja.uuidSesionCaja = this.caja.uuidSesionCaja || uuidSesionCaja;
            await Promise.all([this.cargarProductos(), this.cargarMovimientos()]);
            this.enfocar();
            this.abriendo = false;
            this.refresh.refresh();
            return;
          }
        } catch {
          // Continúa al manejo estándar de error
        }
      }

      /*
       * Si NO es un error de conexión,
       * mostramos el error del backend.
       */
      if (!(error instanceof HttpErrorResponse && error.status === 0 && this.sqlite.disponible && empleado)) {
        await this.error(error, 'No fue posible abrir la caja.');

        this.abriendo = false;
        this.refresh.refresh();
        return;
      }

      /*
       * APERTURA OFFLINE
       */

      this.caja = {
        id: '',

        uuidSesionCaja,

        empleadoId: empleado.id,

        sucursalId: empleado.sucursalId,

        fechaHoraApertura: new Date().toISOString(),

        fondoInicial: Number(this.fondoInicial),

        fechaHoraCierre: null,

        totalVentas: 0,

        totalEfectivo: 0,

        totalTarjeta: 0,

        totalTransferencia: 0,

        totalIngresos: 0,

        totalRetiros: 0,

        efectivoEsperado: Number(this.fondoInicial),

        efectivoContado: null,

        diferencia: 0,

        numeroVentas: 0,

        estado: 'ABIERTA',

        observaciones: null,

        empleado: empleado.nombre,

        nombreSuc: empleado.nombreSuc || '',
      };

      if (this.caja) {
        try {
          await this.sqlite.guardarCajaLocal(this.caja, 'PENDIENTE');
        } catch (err) {
          console.warn('[Cajero] Advertencia guardando apertura offline en SQLite:', err);
        }
      }

      await this.sqlite.encolar(
        'APERTURA',

        uuidSesionCaja,

        {
          uuidSesionCaja,
          fondoInicial: Number(this.fondoInicial),
        },

        10,
      );

      await this.feedback('Caja abierta sin conexión. Pendiente de sincronizar.', 'warning');
    }

    await Promise.all([this.cargarProductos(), this.cargarMovimientos()]);

    this.enfocar();

    this.abriendo = false;
    this.refresh.refresh();
  }

  /* =========================================
     CARGAR PRODUCTOS
  ========================================= */

  async cargarProductos(): Promise<void> {
    this.cargandoProductos = true;
    try {
      const productos = await firstValueFrom(this.ventas.productos());
      this.productos = productos;

      if (this.sqlite.disponible) {
        void this.sqlite.sincronizarCatalogo(this.productos).catch((err) => {
          console.warn('[Cajero] Advertencia sincronizando catálogo local:', err);
        });
      }
    } catch {
      if (this.sqlite.disponible) {
        const productosLocales = await this.sqlite.getProductosLocales();

        this.productos = productosLocales as ProductoPos[];
      }

      if (!this.productos.length) {
        await this.feedback('No hay catálogo local disponible.', 'danger');
      }
    } finally {
      this.cargandoProductos = false;
      this.refresh.refresh();
    }
  }

  /* =========================================
     CARGAR MOVIMIENTOS
  ========================================= */

  async cargarMovimientos(): Promise<void> {
    try {
      this.movimientos = await firstValueFrom(this.cajas.movimientos());
    } catch {
      this.movimientos = [];
    }
  }

  /* =========================================
     AGREGAR PRODUCTO
  ========================================= */

  agregar(producto: ProductoPos): void {
    const resultado = agregarProductoAlCarrito(this.carrito, producto);
    if (resultado.accion === 'sin-existencia') {
      void this.feedback('Este producto no tiene existencias.', 'warning');
      return;
    }
    if (resultado.accion === 'limite') {
      void this.feedback(`Solo hay ${producto.existencia} unidades disponibles.`, 'warning');
      return;
    }
    this.carrito = resultado.carrito;
  }

  /* =========================================
     AUMENTAR CANTIDAD
  ========================================= */

  incrementar(item: ItemVenta): void {
    const resultado = incrementarItemEnCarrito(this.carrito, item.id);
    if (!resultado.aplicado) {
      void this.feedback(`Solo hay ${item.existenciaDisponible} unidades disponibles.`, 'warning');
      return;
    }
    this.carrito = resultado.carrito;
  }

  /* =========================================
     DISMINUIR CANTIDAD
  ========================================= */

  decrementar(item: ItemVenta): void {
    this.carrito = decrementarItemEnCarrito(this.carrito, item.id);
  }

  /* =========================================
     ELIMINAR DEL CARRITO
  ========================================= */

  eliminar(item: ItemVenta): void {
    this.carrito = eliminarItemDelCarrito(this.carrito, item.id);
  }

  /* =========================================
     CÓDIGO / LECTOR HID
  ========================================= */

  agregarDesdeEntrada(): void {
    const codigo = this.busqueda.trim();

    if (!codigo) {
      return;
    }

    const producto = this.productos.find(
      (item) => item.codigoQR?.trim() === codigo || item.sku?.trim().toLowerCase() === codigo.toLowerCase(),
    );

    if (!producto) {
      void this.feedback('Producto no registrado. Verifica el código o búscalo por nombre.', 'warning');

      this.enfocar();

      return;
    }

    this.agregar(producto);

    /*
     * Después de un escaneo HID,
     * limpiamos y devolvemos foco.
     */

    this.busqueda = '';

    this.enfocar();
  }

  /* =========================================
     ESCÁNER DE CÁMARA
  ========================================= */

  private async aplicarResultadoEscaneo(resultado: PosScanResult): Promise<void> {
    try {
      if (resultado.codigo) {
        this.busqueda = resultado.codigo;
        this.agregarDesdeEntrada();
      } else if (resultado.aviso) {
        await this.feedback(resultado.aviso, 'warning');
      }
    } finally {
      this.refresh.refresh();
    }
  }

  async escanear(): Promise<void> {
    if (this.leyendoCodigo) {
      return;
    }

    this.leyendoCodigo = true;
    try {
      await this.scanner.preparar();
      const resultado = await this.scanner.escanear((pendiente) => this.aplicarResultadoEscaneo(pendiente));
      await this.aplicarResultadoEscaneo(resultado);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (!msg.includes('cancel')) {
        console.warn('Error al usar escáner:', error);
        await this.feedback('No se pudo usar la cámara. Puedes escribir el código.', 'danger');
      }
    } finally {
      this.leyendoCodigo = false;
      this.refresh.refresh();
      this.enfocar();
    }
  }

  /* =========================================
     CAMBIAR MÉTODO DE PAGO
  ========================================= */

  cambiarMetodo(): void {
    if (this.metodoPago !== 'EFECTIVO') {
      this.montoRecibido = null;
    }
  }

  seleccionarMetodoPago(metodo: MetodoPago): void {
    this.metodoPago = metodo;
    this.cambiarMetodo();
  }

  /* =========================================
     MODAL COBRO
  ========================================= */

  limpiarCarrito(): void {
    this.carrito = [];
    this.notaAdicional = '';
    this.montoNotaAdicional = null;
    this.clienteFiadoSeleccionado = null;
    this.clienteFiadoSeleccionadoId = null;
    this.busquedaClienteFiado = '';
    this.esVentaFiada = false;
    this.metodoPago = 'EFECTIVO';
  }

  abrirModalCobro(): void {
    if (this.carrito.length > 0 || Number(this.montoNotaAdicional || 0) > 0) {
      this.mostrarModalCobro = true;
      if (!this.esVentaFiada) {
        this.metodoPago = 'EFECTIVO';
        this.montoRecibido = null;
      }
      this.ticketVisible = true;
      void this.cargarClientesFiado();
    }
  }

  async cargarClientesFiado(): Promise<void> {
    try {
      this.clientesFiado = (await firstValueFrom(this.fiadoService.listarDeudores())) || [];
    } catch {
      this.clientesFiado = [];
    }
  }

  filtrarClientesFiado(): void {
    const q = this.busquedaClienteFiado.trim().toLowerCase();
    if (!q) {
      this.clientesFiadoSugeridos = this.clientesFiado.slice(0, 5);
      return;
    }
    this.clientesFiadoSugeridos = this.clientesFiado
      .filter((c) => (c.nombreCompleto || c.nombre || '').toLowerCase().includes(q) || (c.telefono || '').includes(q))
      .slice(0, 8);
  }

  seleccionarClienteFiado(c: ClienteDeudor): void {
    this.clienteFiadoSeleccionado = c;
    this.clienteFiadoSeleccionadoId = String(c.id || c.idCliente);
    this.busquedaClienteFiado = c.nombreCompleto || c.nombre;
    this.clientesFiadoSugeridos = [];
    this.esVentaFiada = true;
    this.metodoPago = 'FIADO';
  }

  onClienteSeleccionadoChange(id: string | null): void {
    this.clienteFiadoSeleccionadoId = id;
    if (!id) {
      this.clienteFiadoSeleccionado = null;
      this.esVentaFiada = false;
      this.metodoPago = 'EFECTIVO';
      return;
    }
    const cliente = this.clientesFiado.find((c) => String(c.id || c.idCliente) === String(id));
    if (cliente) {
      this.seleccionarClienteFiado(cliente);
    } else {
      this.clienteFiadoSeleccionado = null;
    }
  }

  toggleFiarVenta(): void {
    this.esVentaFiada = !this.esVentaFiada;
    if (this.esVentaFiada) {
      this.metodoPago = 'FIADO';
    } else {
      this.metodoPago = 'EFECTIVO';
    }
  }

  async procesarCobroBotonTicket(): Promise<void> {
    if (this.esVentaFiada) {
      if (!this.clienteFiadoSeleccionado) {
        await this.feedback('Por favor selecciona o crea un cliente para registrar el fiado.', 'warning');
        return;
      }

      const cliente = this.clienteFiadoSeleccionado;
      const nuevoSaldo = Number(cliente.saldoDeudor || 0) + this.total;

      const confirmado = await this.dialog.confirm({
        title: 'Confirmar Venta Fiada',
        message: `${cliente.nombreCompleto || cliente.nombre}\nTotal a fiar: ${this.moneda(this.total)}\nDeuda actual: ${this.moneda(cliente.saldoDeudor)}\nNuevo saldo: ${this.moneda(nuevoSaldo)}`,
        type: 'warning',
        icon: 'menu_book',
        confirmText: 'Confirmar y Fiar',
        cancelText: 'Cancelar',
      });

      if (confirmado) {
        this.metodoPago = 'FIADO';
        await this.cobrar();
      }
      return;
    }

    this.abrirModalCobro();
  }

  abrirModalNuevoCliente(sugerenciaNombre?: string): void {
    this.sugerenciaNombreCliente = typeof sugerenciaNombre === 'string' ? sugerenciaNombre.trim() : '';
    this.mostrarModalClienteRapido = true;
  }

  cancelarModalClienteRapido(): void {
    this.mostrarModalClienteRapido = false;
    this.sugerenciaNombreCliente = '';
  }

  async guardarClienteRapido(dto: CrearClienteRapidoDto): Promise<void> {
    if (this.guardandoClienteRapido) return;
    this.guardandoClienteRapido = true;

    try {
      const nuevo = await firstValueFrom(this.fiadoService.crearClienteRapido(dto));
      this.clientesFiado.unshift(nuevo);
      this.seleccionarClienteFiado(nuevo);
      this.mostrarModalClienteRapido = false;
      this.sugerenciaNombreCliente = '';
      await this.feedback(`Cliente ${nuevo.nombreCompleto || nuevo.nombre} registrado con éxito.`, 'success');
    } catch (err: any) {
      await this.feedback(err?.error?.message || 'Error al registrar cliente', 'danger');
    } finally {
      this.guardandoClienteRapido = false;
      this.refresh.refresh();
    }
  }

  crearNuevoClienteFiadoRapido(sugerenciaNombre?: string): void {
    this.abrirModalNuevoCliente(sugerenciaNombre);
  }

  /* =========================================
     ABONO DE FIADO EN CAJA
  ========================================= */

  abrirModalAbono(cliente?: ClienteDeudor | null): void {
    const c = cliente || this.clienteFiadoSeleccionado;
    if (!c) return;
    this.clienteAbono = c;
    this.montoAbono = Number(c.saldoDeudor || 0) > 0 ? Number(c.saldoDeudor) : null;
    this.metodoPagoAbono = 'EFECTIVO';
    this.conceptoAbono = 'Abono a cuenta en caja';
    this.guardandoAbono = false;
    this.mostrarModalAbono = true;
  }

  cerrarModalAbono(): void {
    this.mostrarModalAbono = false;
    this.clienteAbono = null;
    this.montoAbono = null;
    this.guardandoAbono = false;
  }

  setMontoAbonoPos(monto: number): void {
    this.montoAbono = monto;
  }

  setMontoAbonoTotalPos(): void {
    if (this.clienteAbono) {
      this.montoAbono = Number(this.clienteAbono.saldoDeudor || 0);
    }
  }

  async guardarAbonoPos(): Promise<void> {
    if (!this.clienteAbono) return;

    const monto = Number(this.montoAbono);
    if (isNaN(monto) || monto <= 0) {
      await this.feedback('Ingresa un monto válido mayor a 0', 'warning');
      return;
    }

    this.guardandoAbono = true;
    try {
      const res = await firstValueFrom(
        this.fiadoService.registrarAbono(this.clienteAbono.idCliente || this.clienteAbono.id, {
          uuidAbono: crypto.randomUUID(),
          monto,
          metodoPago: this.metodoPagoAbono,
          concepto: this.conceptoAbono.trim() || 'Abono a cuenta en caja',
        }),
      );

      const nuevoSaldo = Number(res.nuevoSaldo || 0);
      this.clienteAbono.saldoDeudor = nuevoSaldo;
      if (
        this.clienteFiadoSeleccionado &&
        (this.clienteFiadoSeleccionado.idCliente === this.clienteAbono.idCliente ||
          this.clienteFiadoSeleccionado.id === this.clienteAbono.id)
      ) {
        this.clienteFiadoSeleccionado.saldoDeudor = nuevoSaldo;
      }

      const idx = this.clientesFiado.findIndex(
        (c) => c.id === this.clienteAbono!.id || c.idCliente === this.clienteAbono!.idCliente,
      );
      if (idx !== -1) {
        this.clientesFiado[idx].saldoDeudor = nuevoSaldo;
      }

      if (this.caja && this.metodoPagoAbono === 'EFECTIVO') {
        this.caja.totalIngresos = Number(this.caja.totalIngresos || 0) + monto;
        this.caja.totalEfectivo = Number(this.caja.totalEfectivo || 0) + monto;
      }

      await this.feedback(res.mensaje || `Abono de ${this.moneda(monto)} recibido con éxito`, 'success');
      this.cerrarModalAbono();
    } catch (err: any) {
      console.error('Error al registrar abono en POS:', err);
      await this.feedback(err?.error?.message || 'Error al registrar abono', 'danger');
    } finally {
      this.guardandoAbono = false;
      this.refresh.refresh();
    }
  }

  /* =========================================
     COBRAR
  ========================================= */

  async cobrar(): Promise<void> {
    if (!this.puedeCobrar || !this.caja) {
      return;
    }

    this.procesandoVenta = true;

    const uuidVenta = crypto.randomUUID();
    const extra = Math.max(0, Number(this.montoNotaAdicional || 0));

    const dto: any = {
      uuidVenta,

      items: this.carrito.map((item) => ({
        id: item.id,
        cantidad: item.cantidad,
      })),

      metodoPago: this.metodoPago,

      idCliente:
        this.metodoPago === 'FIADO' && this.clienteFiadoSeleccionado
          ? this.clienteFiadoSeleccionado.idCliente || Number(this.clienteFiadoSeleccionado.id)
          : null,

      clienteNombre:
        this.metodoPago === 'FIADO' && this.clienteFiadoSeleccionado
          ? this.clienteFiadoSeleccionado.nombreCompleto || this.clienteFiadoSeleccionado.nombre
          : null,

      montoRecibido: this.metodoPago === 'EFECTIVO' ? Number(this.montoRecibido) : null,

      nota: this.notaAdicional.trim() || null,

      montoNota: extra > 0 ? extra : null,
    };

    try {
      /*
       * ONLINE:
       * el backend registra venta,
       * detalle y descuenta inventario.
       */

      const venta = await firstValueFrom(this.ventas.cobrar(dto));

      await this.confirmarVenta(venta);
    } catch (error) {
      const empleado = this.auth.sesion?.empleado;

      /*
       * Si no fue una pérdida de red,
       * no creamos venta offline.
       */

      if (!(error instanceof HttpErrorResponse && error.status === 0 && this.sqlite.disponible && empleado)) {
        await this.error(error, 'No fue posible registrar la venta.');

        this.procesandoVenta = false;
        this.refresh.refresh();
        return;
      }

      /*
       * VENTA OFFLINE
       */

      const itemsOffline = this.carrito.map((item) => ({
        id: item.id,

        nombre: item.nombre,

        cantidad: item.cantidad,

        precioUnitario: item.precioUnitario,

        subtotal: item.subtotal,
      }));

      if (extra > 0) {
        itemsOffline.push({
          id: '0',
          nombre: this.notaAdicional.trim() ? `Extra: ${this.notaAdicional.trim()}` : 'Artículo adicional sin código',
          cantidad: 1,
          precioUnitario: extra,
          subtotal: extra,
        });
      }

      await this.sqlite.guardarVentaOffline({
        uuidVenta,

        uuidSesionCaja: this.caja.uuidSesionCaja,

        empleadoId: empleado.id,

        sucursalId: empleado.sucursalId,

        total: this.total,

        metodoPago: this.metodoPago,

        montoRecibido: dto.montoRecibido,

        items: itemsOffline,
      });

      await this.sqlite.encolar(
        'VENTA',

        uuidVenta,

        dto,

        Date.now(),
      );

      await this.feedback('Venta guardada sin conexión. Pendiente de sincronizar.', 'warning');
    }

    /*
     * Limpiar venta.
     */

    this.mostrarModalCobro = false;
    this.carrito = [];
    this.notaAdicional = '';
    this.montoNotaAdicional = null;
    this.montoRecibido = null;
    this.metodoPago = 'EFECTIVO';
    this.clienteFiadoSeleccionado = null;
    this.clienteFiadoSeleccionadoId = null;
    this.busquedaClienteFiado = '';
    this.esVentaFiada = false;
    this.ticketVisible = false;

    /*
     * Refrescar catálogo y cartera de fiados.
     */

    await Promise.all([this.cargarProductos(), this.cargarClientesFiado()]);

    this.enfocar();

    this.procesandoVenta = false;
    this.refresh.refresh();
  }

  /* =========================================
     MOVIMIENTO DE CAJA
  ========================================= */

  async registrarMovimiento(): Promise<void> {
    if (!this.caja || !this.montoMovimiento || this.montoMovimiento <= 0 || !this.conceptoMovimiento.trim()) {
      return;
    }

    const uuidMovimientoCaja = crypto.randomUUID();

    const payload = {
      uuidMovimientoCaja,

      tipoMovimiento: this.tipoMovimiento,

      monto: Number(this.montoMovimiento),

      concepto: this.conceptoMovimiento.trim(),
    };

    try {
      await firstValueFrom(
        this.cajas.registrarMovimiento(
          uuidMovimientoCaja,

          payload.tipoMovimiento,

          payload.monto,

          payload.concepto,
        ),
      );

      await this.feedback('Movimiento registrado.', 'success');
    } catch (error) {
      const empleado = this.auth.sesion?.empleado;

      if (!(error instanceof HttpErrorResponse && error.status === 0 && this.sqlite.disponible && empleado)) {
        await this.error(error, 'No fue posible registrar el movimiento.');

        this.refresh.refresh();
        return;
      }

      /*
       * MOVIMIENTO OFFLINE
       */

      await this.sqlite.guardarMovimientoOffline({
        ...payload,

        uuidSesionCaja: this.caja.uuidSesionCaja,

        empleadoId: empleado.id,
      });

      await this.sqlite.encolar(
        'MOVIMIENTO',

        uuidMovimientoCaja,

        payload,

        Date.now(),
      );

      await this.feedback('Movimiento guardado sin conexión. Pendiente de sincronizar.', 'warning');
    }

    this.mostrarMovimiento = false;

    this.montoMovimiento = null;

    this.conceptoMovimiento = '';

    await this.cargarMovimientos();
    this.refresh.refresh();
  }

  /* =========================================
     ABRIR CORTE
  ========================================= */

  async abrirCorte(): Promise<void> {
    if (!this.caja) {
      await this.feedback('No hay una caja abierta para realizar el corte.', 'warning');
      return;
    }

    this.mostrarCorte = true;
    this.cargandoCorte = true;
    this.efectivoContado = null;
    this.observaciones = '';

    try {
      this.resumen = await firstValueFrom(this.cajas.resumen());
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 0 && this.sqlite.disponible)) {
        await this.error(error, 'No fue posible calcular el corte.');
        this.mostrarCorte = false;
        this.refresh.refresh();
        return;
      }

      /*
       * RESUMEN OFFLINE
       */

      const resumenLocal = await this.sqlite.resumenCajaLocal(this.caja.uuidSesionCaja);

      this.resumen = {
        ...this.caja,

        ...resumenLocal,

        efectivoEsperado:
          Number(this.caja.fondoInicial) +
          Number(resumenLocal.totalEfectivo) +
          Number(resumenLocal.totalIngresos) -
          Number(resumenLocal.totalRetiros),
      };
    } finally {
      this.cargandoCorte = false;
      this.refresh.refresh();
    }
  }

  /* =========================================
     CERRAR CAJA
  ========================================= */

  async cerrarCaja(): Promise<void> {
    if (!this.caja || this.efectivoContado === null || this.efectivoContado < 0 || this.cerrando) {
      return;
    }

    const confirmado = await this.dialog.confirm({
      title: 'Cerrar caja',
      message: 'Una caja cerrada no puede modificarse. ¿Deseas continuar?',
      type: 'warning',
      icon: 'lock',
      confirmText: 'Cerrar caja',
      cancelText: 'Cancelar',
    });

    if (!confirmado) {
      return;
    }

    this.cerrando = true;

    const uuidSesionCaja = this.caja.uuidSesionCaja;

    const payload = {
      uuidSesionCaja,

      efectivoContado: Number(this.efectivoContado),

      observaciones: this.observaciones.trim(),
    };

    try {
      /*
       * CIERRE ONLINE
       */

      this.ultimaCaja = await firstValueFrom(
        this.cajas.cerrar(
          payload.efectivoContado,

          payload.observaciones,
        ),
      );

      /*
       * MUY IMPORTANTE:
       * cerrar también copia SQLite.
       */

      if (this.sqlite.disponible) {
        await this.sqlite.marcarCajaCerrada(
          uuidSesionCaja,

          'SINCRONIZADA',

          this.ultimaCaja,
        );
      }
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 0 && this.sqlite.disponible)) {
        await this.error(error, 'No fue posible cerrar la caja.');

        this.cerrando = false;
        this.refresh.refresh();
        return;
      }

      /*
       * CIERRE OFFLINE
       */

      await this.sqlite.cerrarCajaOffline(
        uuidSesionCaja,

        payload.efectivoContado,

        payload.observaciones,
      );

      /*
       * El cierre queda después
       * de operaciones anteriores.
       */

      await this.sqlite.encolar(
        'CIERRE',

        `${uuidSesionCaja}-cierre`,

        payload,

        Number.MAX_SAFE_INTEGER,
      );

      this.ultimaCaja = {
        ...this.resumen!,

        efectivoContado: payload.efectivoContado,

        diferencia: payload.efectivoContado - Number(this.resumen?.efectivoEsperado || 0),

        estado: 'CERRADA',

        fechaHoraCierre: new Date().toISOString(),

        observaciones: payload.observaciones,
      };

      await this.feedback(
        'Cierre guardado sin conexión. Se completará al sincronizar operaciones pendientes.',
        'warning',
      );
    }

    this.caja = null;

    this.mostrarCorte = false;

    this.carrito = [];
    this.notaAdicional = '';
    this.montoNotaAdicional = null;

    this.cerrando = false;
    this.refresh.refresh();
  }

  /* =========================================
     CONFLICTOS DE SINCRONIZACIÓN
  ========================================= */

  async abrirModalConflictos(): Promise<void> {
    await this.cargarConflictos();
    this.mostrarModalConflictos = true;
    this.refresh.refresh();
  }

  async cargarConflictos(): Promise<void> {
    if (!this.sqlite.disponible) return;
    const raw = await this.sync.obtenerConflictos();
    this.conflictosLista = raw.map((item) => {
      let payloadParsed: any = {};
      try {
        payloadParsed = JSON.parse(item.payload);
      } catch {
        payloadParsed = {};
      }
      return {
        id: item.id,
        tipo: item.tipo,
        uuid: item.uuid,
        payloadParsed,
        error: item.error,
      };
    });
    this.refresh.refresh();
  }

  async forzarConflicto(uuid: string): Promise<void> {
    const confirmado = await this.dialog.confirm({
      title: 'Autorizar sobregiro de inventario',
      message:
        '¿Deseas forzar la sincronización de esta venta? El inventario en el servidor quedará registrado con sobregiro autorizado y la venta se sumará a los reportes y arqueo de caja.',
      type: 'warning',
      confirmText: 'Forzar sincronización',
      cancelText: 'Cancelar',
    });
    if (!confirmado) return;

    this.procesandoConflictoUuid = uuid;
    try {
      await this.sync.forzarConflicto(uuid);
      await this.feedback('Venta reenviada con sobregiro autorizado.', 'success');
      await this.cargarConflictos();
      if (this.conflictosLista.length === 0) {
        this.mostrarModalConflictos = false;
      }
    } catch (err) {
      await this.error(err, 'No fue posible forzar la venta.');
    } finally {
      this.procesandoConflictoUuid = null;
      this.refresh.refresh();
    }
  }

  async descartarConflicto(uuid: string): Promise<void> {
    const confirmado = await this.dialog.confirm({
      title: 'Descartar venta en conflicto',
      message:
        'La venta local se marcará como descartada y no se contabilizará en el arqueo ni en el servidor. ¿Deseas continuar?',
      type: 'danger',
      confirmText: 'Descartar venta',
      cancelText: 'Cancelar',
    });
    if (!confirmado) return;

    this.procesandoConflictoUuid = uuid;
    try {
      await this.sync.descartarConflicto(uuid, 'Descartada manualmente por el cajero/administrador');
      await this.feedback('Venta descartada correctamente.', 'warning');
      await this.cargarConflictos();
      if (this.conflictosLista.length === 0) {
        this.mostrarModalConflictos = false;
      }
    } catch (err) {
      await this.error(err, 'No fue posible descartar la venta.');
    } finally {
      this.procesandoConflictoUuid = null;
      this.refresh.refresh();
    }
  }

  /* =========================================
     IMÁGENES
  ========================================= */

  imagen(ruta: string | null): string | null {
    return this.imagenes.resolver(ruta);
  }

  mostrarImagen(evento: Event): void {
    const imagen = evento.target as HTMLImageElement;

    imagen.style.display = '';
  }

  ocultarImagen(evento: Event): void {
    const imagen = evento.target as HTMLImageElement;

    imagen.style.display = 'none';
  }

  /* =========================================
     BARRA MÓVIL
  ========================================= */

  irAlResumen(): void {
    this.ticketVisible = true;
    document.getElementById('resumenVenta')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  /* =========================================
     FOCO DEL LECTOR HID
  ========================================= */

  private enfocar(): void {
    setTimeout(() => {
      const el = (this.lector as any)?.nativeElement || this.lector;
      if (typeof el?.focus === 'function') {
        el.focus();
      } else if (typeof el?.setFocus === 'function') {
        void el.setFocus();
      }
    }, 80);
  }

  /* =========================================
     NORMALIZAR BÚSQUEDA
  ========================================= */

  private normalizar(valor: unknown): string {
    return String(valor ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  /* =========================================
     MOSTRAR ERROR
  ========================================= */

  private async error(error: unknown, mensajeFallback: string): Promise<void> {
    const mensaje = error instanceof HttpErrorResponse && error.error?.message ? error.error.message : mensajeFallback;

    await this.feedback(mensaje, 'danger');
  }

  /* =========================================
     TOAST
  ========================================= */

  private async feedback(message: string, color: 'success' | 'danger' | 'warning'): Promise<void> {
    const toast = await this.toast.create({
      message,

      color,

      duration: 3000,

      position: 'top',
    });

    await toast.present();
  }

  /* =========================================
     VENTA REALIZADA
  ========================================= */

  private async confirmarVenta(venta?: VentaRegistrada | null): Promise<void> {
    const total = venta?.total ?? this.total;
    const cambio = venta?.cambio ?? this.cambio;
    const folio = venta?.id ? `Folio #${venta.id}` : 'Venta procesada';
    const esFiado = (venta?.metodoPago ?? this.metodoPago) === 'FIADO';

    const mensaje = esFiado
      ? `${folio} — Total: ${this.moneda(total)} · Cargado a cuenta corriente de fiado`
      : `${folio} — Total: ${this.moneda(total)} · Cambio: ${this.moneda(cambio)}`;

    const confirmado = await this.dialog.confirm({
      title: esFiado ? '¡Fiado registrado con éxito!' : '¡Venta realizada!',
      message: mensaje,
      type: 'success',
      icon: esFiado ? 'menu_book' : 'check_circle',
      confirmText: venta?.id ? 'Ver comprobante' : 'Aceptar',
      cancelText: 'Nueva venta',
    });

    if (confirmado && venta?.id) {
      location.assign(`/ventas/${venta.id}`);
    }
  }

  /* =========================================
     FORMATO MONEDA
  ========================================= */

  moneda(valor: number): string {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
    }).format(Number(valor));
  }

  trackByProducto(index: number, producto: any): string | number {
    return producto?.uuid || producto?.id || index;
  }
}
