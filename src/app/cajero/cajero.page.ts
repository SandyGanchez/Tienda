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

import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';

import { AlertController, IonSearchbar, ToastController } from '@ionic/angular';

import { firstValueFrom } from 'rxjs';

import { Caja, MovimientoCaja, TipoMovimiento } from '../models/caja';

import { ItemVenta, MetodoPago, ProductoPos, VentaRegistrada } from '../models/venta';

import { AuthService } from '../services/auth.service';
import { CajaService } from '../services/caja.service';
import { ImagenesService } from '../services/imagenes.service';
import { SqliteService } from '../services/sqlite.service';
import { ScanFeedbackService } from '../services/scan-feedback.service';
import { SyncService } from '../services/sync.service';
import { VentaService } from '../services/venta.service';
import { DialogService } from '../services/dialog.service';
import { TicketService } from '../services/ticket.service';
import { FiadoService } from '../services/fiado.service';
import { ClienteDeudor, CrearClienteRapidoDto } from '../models/fiado';

@Component({
  selector: 'app-cajero',
  templateUrl: './cajero.page.html',
  styleUrls: ['./cajero.page.scss'],
  standalone: false,
})
export class CajeroPage implements OnInit, AfterViewInit, OnDestroy {
  /* =========================================
     REFERENCIAS
  ========================================= */

  @ViewChild('lector')
  lector?: ElementRef<HTMLInputElement> | IonSearchbar;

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
  private readonly scanFeedback = inject(ScanFeedbackService);
  private readonly toast = inject(ToastController);
  private readonly alertController = inject(AlertController);
  private readonly dialog = inject(DialogService);
  private readonly cdr = inject(ChangeDetectorRef);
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
     FORMATOS DE ESCÁNER
  ========================================= */

  private readonly formatos = [
    BarcodeFormat.Ean13,
    BarcodeFormat.Ean8,
    BarcodeFormat.UpcA,
    BarcodeFormat.UpcE,
    BarcodeFormat.Code128,
    BarcodeFormat.QrCode,
  ];

  /* =========================================
     INICIO
  ========================================= */

  ngOnInit(): void {
    void this.iniciar();
    this.precargarModuloEscaner();
  }

  private precargarModuloEscaner(): void {
    if (Capacitor.getPlatform() === 'android') {
      BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()
        .then(({ available }) => {
          if (!available) {
            void BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {});
          }
        })
        .catch(() => {});
    }
  }

  ionViewWillEnter(): void {
    void this.iniciar();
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
    const articulosCarrito = this.carrito.reduce((total, item) => total + Number(item.cantidad), 0);
    return articulosCarrito + (Number(this.montoNotaAdicional || 0) > 0 ? 1 : 0);
  }

  /* =========================================
     TOTAL
  ========================================= */

  get total(): number {
    const totalCarrito = this.carrito.reduce((suma, item) => suma + Number(item.subtotal), 0);
    const montoExtra = Math.max(0, Number(this.montoNotaAdicional || 0));
    return Number((totalCarrito + montoExtra).toFixed(2));
  }

  /* =========================================
     CAMBIO
  ========================================= */

  get cambio(): number {
    if (this.metodoPago !== 'EFECTIVO') {
      return 0;
    }

    return Math.max(0, Number(this.montoRecibido || 0) - this.total);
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
    if (producto.existencia <= 0) {
      void this.feedback('Este producto no tiene existencias.', 'warning');

      return;
    }

    const itemExistente = this.carrito.find((item) => item.id === producto.id);

    if (itemExistente) {
      this.incrementar(itemExistente);

      return;
    }

    this.carrito = [
      ...this.carrito,

      {
        id: producto.id,

        nombre: producto.nombre,

        precioUnitario: Number(producto.precioVenta),

        cantidad: 1,

        existenciaDisponible: producto.existencia,

        subtotal: Number(producto.precioVenta),

        imagen: producto.imagen,
      },
    ];
  }

  /* =========================================
     AUMENTAR CANTIDAD
  ========================================= */

  incrementar(item: ItemVenta): void {
    if (item.cantidad >= item.existenciaDisponible) {
      void this.feedback(`Solo hay ${item.existenciaDisponible} unidades disponibles.`, 'warning');

      return;
    }

    item.cantidad++;

    item.subtotal = item.precioUnitario * item.cantidad;

    this.carrito = [...this.carrito];
  }

  /* =========================================
     DISMINUIR CANTIDAD
  ========================================= */

  decrementar(item: ItemVenta): void {
    if (item.cantidad <= 1) {
      this.eliminar(item);

      return;
    }

    item.cantidad--;

    item.subtotal = item.precioUnitario * item.cantidad;

    this.carrito = [...this.carrito];
  }

  /* =========================================
     ELIMINAR DEL CARRITO
  ========================================= */

  eliminar(item: ItemVenta): void {
    this.carrito = this.carrito.filter((producto) => producto.id !== item.id);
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

  async escanear(): Promise<void> {
    if (this.leyendoCodigo) {
      return;
    }

    this.leyendoCodigo = true;
    await this.scanFeedback.preparar();

    try {
      if (Capacitor.isNativePlatform()) {
        await this.escanearNativo();
      } else {
        await this.escanearWeb();
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (!msg.includes('cancel')) {
        console.warn('Error al usar escáner:', error);
        await this.feedback('No se pudo usar la cámara. Puedes escribir el código.', 'danger');
      }
    } finally {
      this.leyendoCodigo = false;
      this.enfocar();
    }
  }

  private async escanearNativo(): Promise<void> {
    const soporte = await BarcodeScanner.isSupported().catch(() => ({ supported: false }));
    let moduloListo = soporte.supported;

    if (soporte.supported && Capacitor.getPlatform() === 'android') {
      try {
        const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
        if (!available) {
          void BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {});
          moduloListo = false;
        }
      } catch {
        moduloListo = false;
      }
    }

    if (moduloListo) {
      try {
        const lectura = await BarcodeScanner.scan({
          formats: this.formatos,
          autoZoom: true,
        });

        const codigo = lectura.barcodes[0]?.rawValue?.trim();
        if (codigo) {
          await this.scanFeedback.feedbackLecturaCorrecta();
          this.busqueda = codigo;
          this.agregarDesdeEntrada();
        }
        return;
      } catch (scanError: unknown) {
        const msg = scanError instanceof Error ? scanError.message.toLowerCase() : String(scanError).toLowerCase();
        if (msg.includes('cancel')) {
          return;
        }
        console.warn('Fallo BarcodeScanner.scan, recurriendo a cámara con foto:', scanError);
      }
    }

    // Fallback nativo: Abrir la cámara directamente para tomar una foto y decodificar con ML Kit local
    await this.escanearConFotoNativa();
  }

  private async escanearConFotoNativa(): Promise<void> {
    try {
      const permisos = await Camera.checkPermissions().catch(() => ({ camera: 'prompt' }));
      if (permisos.camera !== 'granted') {
        const estado = await Camera.requestPermissions({ permissions: ['camera'] }).catch(() => ({ camera: 'denied' }));
        if (estado.camera !== 'granted') {
          await this.feedback('Necesitas permitir acceso a la cámara.', 'warning');
          return;
        }
      }

      const foto = await Camera.getPhoto({
        source: CameraSource.Camera,
        resultType: CameraResultType.Uri,
        quality: 90,
        allowEditing: false,
        saveToGallery: false,
        correctOrientation: true,
      });

      let ruta = foto.path || foto.webPath;
      if (!ruta) return;
      if (ruta.startsWith('/') && !ruta.startsWith('file://') && !ruta.startsWith('content://')) {
        ruta = `file://${ruta}`;
      }

      const resultado = await BarcodeScanner.readBarcodesFromImage({
        path: ruta,
        formats: this.formatos,
      }).catch(() => null);

      const codigo = resultado?.barcodes?.[0]?.rawValue?.trim();
      if (codigo) {
        await this.scanFeedback.feedbackLecturaCorrecta();
        this.busqueda = codigo;
        this.agregarDesdeEntrada();
      } else {
        await this.feedback(
          'Foto capturada. Si el código no se autodetectó, puedes escribirlo manualmente.',
          'warning',
        );
      }
    } catch (camError: unknown) {
      const msg = camError instanceof Error ? camError.message.toLowerCase() : String(camError).toLowerCase();
      if (msg.includes('cancel')) return;
      throw camError;
    }
  }

  private async escanearWeb(): Promise<void> {
    try {
      const foto = await Camera.getPhoto({
        source: CameraSource.Camera,
        resultType: CameraResultType.Uri,
        quality: 85,
        webUseInput: true,
      });

      const preview = foto.webPath || foto.path;
      if (preview) {
        await this.decodificarFotoWeb(preview);
      }
    } catch (camError: unknown) {
      const msg = camError instanceof Error ? camError.message.toLowerCase() : String(camError).toLowerCase();
      if (msg.includes('cancel')) return;

      // Fallback a selector de archivo de cámara web directo
      this.abrirInputCamaraWeb();
    }
  }

  private abrirInputCamaraWeb(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const preview = URL.createObjectURL(file);
      await this.decodificarFotoWeb(preview);
      URL.revokeObjectURL(preview);
    };
    input.click();
  }

  private async decodificarFotoWeb(imageSrc: string): Promise<void> {
    if (typeof (window as any).BarcodeDetector !== 'undefined') {
      try {
        const img = new Image();
        img.src = imageSrc;
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
        const detector = new (window as any).BarcodeDetector();
        const detectados = await detector.detect(img);
        if (detectados.length > 0 && detectados[0].rawValue) {
          await this.scanFeedback.feedbackLecturaCorrecta();
          this.busqueda = detectados[0].rawValue.trim();
          this.agregarDesdeEntrada();
          return;
        }
      } catch (e) {
        console.warn('Fallo detección de código en web:', e);
      }
    }
    await this.feedback('Foto capturada. Puedes escribir o confirmar el código en la barra de búsqueda.', 'warning');
  }

  /* =========================================
     CAMBIAR MÉTODO DE PAGO
  ========================================= */

  cambiarMetodo(): void {
    if (this.metodoPago !== 'EFECTIVO') {
      this.montoRecibido = null;
    }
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

      const alert = await this.alertController.create({
        header: 'Confirmar Venta Fiada',
        subHeader: cliente.nombreCompleto || cliente.nombre,
        message: `Total a fiar: ${this.moneda(this.total)}<br>Deuda actual: ${this.moneda(cliente.saldoDeudor)}<br><strong>Nuevo saldo: ${this.moneda(nuevoSaldo)}</strong>`,
        buttons: [
          {
            text: 'Cancelar',
            role: 'cancel',
          },
          {
            text: 'Confirmar y Fiar',
            handler: () => {
              this.metodoPago = 'FIADO';
              void this.cobrar();
            },
          },
        ],
      });

      await alert.present();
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
  }

  /* =========================================
     CONFLICTOS DE SINCRONIZACIÓN
  ========================================= */

  async abrirModalConflictos(): Promise<void> {
    await this.cargarConflictos();
    this.mostrarModalConflictos = true;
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
