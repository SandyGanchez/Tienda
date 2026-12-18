import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AdminShellComponent } from '../shared/admin-shell/admin-shell.component';
import { ProductCardComponent } from '../shared/product-card/product-card.component';
import { ModalShellComponent } from '../shared/modal-shell/modal-shell.component';
import { UiSkeletonComponent } from '../shared/ui/skeleton.component';
import { ProductoFormModalComponent } from './producto-form-modal/producto-form-modal.component';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, ViewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { firstValueFrom } from 'rxjs';
import { Categoria } from '../models/categoria';
import { Marca } from '../models/marca';
import { Producto } from '../models/productos';
import { CatalogosService } from '../services/catalogos.service';
import { ProductosService } from '../services/productos.service';
import { SqliteService } from '../services/sqlite.service';
import { ZonelessRefreshService } from '../services/zoneless-refresh.service';
import { DialogService } from '../services/dialog.service';
import { ToastService } from '../shared/ui/toast.service';

type TipoFeedback = 'success' | 'danger' | 'warning' | 'primary';
type FiltroStock = 'todos' | 'disponible' | 'bajo' | 'sin-stock';
type EstadoStock = Exclude<FiltroStock, 'todos'>;

@Component({
  selector: 'app-productos',
  templateUrl: './productos.page.html',
  styleUrls: ['./productos.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    AdminShellComponent,
    ProductCardComponent,
    ModalShellComponent,
    UiSkeletonComponent,
    ProductoFormModalComponent,
  ],
})
export class ProductosPage implements OnInit {
  productos: Producto[] = [];
  marcas: Marca[] = [];
  categorias: Categoria[] = [];
  busquedaProducto = '';
  filtroCategoria: any = 0;
  filtroMarca = 0;
  filtroStock: FiltroStock = 'todos';
  cargandoProductos = true;

  mostrarModalProducto = false;
  mostrarOpcionesAgregar = false;
  productoEditando: Producto | null = null;

  @ViewChild(ProductoFormModalComponent) formModal?: ProductoFormModalComponent;

  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ProductosService);
  private readonly catalogosApi = inject(CatalogosService);
  private readonly sqlite = inject(SqliteService);
  private readonly toastController = inject(ToastService);
  private readonly dialog = inject(DialogService);
  private readonly refresh = inject(ZonelessRefreshService);

  ngOnInit(): void {
    this.route.queryParams.subscribe((params) => {
      if (params['stock'] === 'bajo') {
        this.filtroStock = 'bajo';
      } else if (params['stock'] === 'sin-stock') {
        this.filtroStock = 'sin-stock';
      }
      this.refresh.refresh();
    });
    this.cargarProductos();
    this.cargarMarcas();
    this.cargarCategorias();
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

  get productosFiltrados(): Producto[] {
    const termino = this.busquedaProducto.trim().toLowerCase();
    return this.productos.filter((producto) => {
      const coincideTexto =
        !termino ||
        [producto.nombre, producto.codigoQR, producto.sku].some((valor) =>
          (valor || '').toLowerCase().includes(termino),
        );
      const coincideCategoria =
        !this.filtroCategoria ||
        this.filtroCategoria === 0 ||
        String(producto.categoria?.id) === String(this.filtroCategoria) ||
        String(producto.idCat) === String(this.filtroCategoria);
      const coincideMarca =
        !this.filtroMarca ||
        this.filtroMarca === 0 ||
        String(producto.marca?.id) === String(this.filtroMarca) ||
        String(producto.idMarca) === String(this.filtroMarca);
      const coincideStock =
        this.filtroStock === 'todos' ||
        (this.filtroStock === 'bajo'
          ? producto.stockMinimo !== null &&
            producto.existencia !== null &&
            Number(producto.existencia) <= Number(producto.stockMinimo)
          : this.estadoStock(producto) === this.filtroStock);
      return coincideTexto && coincideCategoria && coincideMarca && coincideStock;
    });
  }

  get totalDisponibles(): number {
    return this.productos.filter((p) => this.estadoStock(p) === 'disponible').length;
  }
  get totalStockBajoInventario(): number {
    return this.productos.filter(
      (p) => p.stockMinimo !== null && p.existencia !== null && Number(p.existencia) <= Number(p.stockMinimo),
    ).length;
  }
  get totalSinStock(): number {
    return this.productos.filter((p) => this.estadoStock(p) === 'sin-stock').length;
  }
  get hayFiltrosProductos(): boolean {
    return Boolean(
      this.busquedaProducto.trim() || this.filtroCategoria || this.filtroMarca || this.filtroStock !== 'todos',
    );
  }

  cargarProductos(): void {
    this.cargandoProductos = true;
    this.api.getProductos().subscribe({
      next: async (productos) => {
        this.productos = this.productosUnicos(productos);
        this.cargandoProductos = false;
        if (this.sqlite.disponible) {
          try {
            await this.sqlite.sincronizarCatalogo(this.productos);
          } catch (error) {
            console.error('Error al sincronizar catálogo con SQLite:', error);
          }
        }
        this.refresh.refresh();
      },
      error: async (error: unknown) => {
        console.error('No se pudieron cargar los productos del servidor, intentando SQLite...', error);
        if (this.sqlite.disponible) {
          try {
            const locales = await this.sqlite.getProductosLocales();
            if (locales && locales.length > 0) {
              this.productos = this.productosUnicos(locales as Producto[]);
            }
          } catch (localError) {
            console.error('Error al leer productos locales:', localError);
          }
        }
        this.cargandoProductos = false;
        this.refresh.refresh();
      },
    });
  }

  cargarMarcas(): void {
    this.catalogosApi.getMarcas().subscribe({
      next: async (marcas) => {
        this.marcas = marcas;
        if (this.sqlite.disponible) {
          try {
            await this.sqlite.sincronizarMarcas(marcas);
          } catch (err) {
            console.error('Error al sincronizar marcas en SQLite:', err);
          }
        }
        this.refresh.refresh();
      },
      error: async (error: unknown) => {
        console.error('No se pudieron cargar las marcas del servidor, intentando SQLite...', error);
        if (this.sqlite.disponible) {
          try {
            const locales = await this.sqlite.getMarcasLocales();
            if (locales && locales.length > 0) {
              this.marcas = locales;
            }
          } catch (localError) {
            console.error('Error al leer marcas locales:', localError);
          }
        }
        this.refresh.refresh();
      },
    });
  }

  cargarCategorias(): void {
    this.catalogosApi.getCategorias().subscribe({
      next: async (categorias) => {
        this.categorias = categorias;
        if (this.sqlite.disponible) {
          try {
            await this.sqlite.sincronizarCategorias(categorias);
          } catch (err) {
            console.error('Error al sincronizar categorías en SQLite:', err);
          }
        }
        this.refresh.refresh();
      },
      error: async (error: unknown) => {
        console.error('No se pudieron cargar las categorías del servidor, intentando SQLite...', error);
        if (this.sqlite.disponible) {
          try {
            const locales = await this.sqlite.getCategoriasLocales();
            if (locales && locales.length > 0) {
              this.categorias = locales;
            }
          } catch (localError) {
            console.error('Error al leer categorías locales:', localError);
          }
        }
        this.refresh.refresh();
      },
    });
  }

  estadoStock(producto: Producto): EstadoStock {
    const existencia = Number(producto.existencia ?? 0);
    if (existencia <= 0) return 'sin-stock';
    if (producto.stockMinimo !== null && existencia <= Number(producto.stockMinimo)) return 'bajo';
    return 'disponible';
  }

  etiquetaStock(producto: Producto): string {
    return { disponible: 'Disponible', bajo: 'Stock bajo', 'sin-stock': 'Sin stock' }[this.estadoStock(producto)];
  }

  limpiarFiltrosProductos(): void {
    this.busquedaProducto = '';
    this.filtroCategoria = 0;
    this.filtroMarca = 0;
    this.filtroStock = 'todos';
  }

  abrirNuevoProducto(): void {
    this.productoEditando = null;
    this.mostrarOpcionesAgregar = false;
    this.mostrarModalProducto = true;
  }

  abrirOpcionesAgregar(): void {
    this.mostrarOpcionesAgregar = true;
  }

  editarProducto(producto: Producto): void {
    this.mostrarOpcionesAgregar = false;
    this.productoEditando = producto;
    this.mostrarModalProducto = true;
  }

  cancelarModalProducto(): void {
    this.mostrarModalProducto = false;
    this.productoEditando = null;
  }

  onProductoSaved(producto: Producto): void {
    this.productos = this.productosUnicos(this.reemplazarPorId(this.productos, producto, 'id'));
  }

  onCategoriaCreada(categoria: Categoria): void {
    this.categorias = this.reemplazarPorId(this.categorias, categoria, 'id');
  }

  onMarcaCreada(marca: Marca): void {
    this.marcas = this.reemplazarPorId(this.marcas, marca, 'id');
  }

  escanearCodigoEnVivo(): void {
    void this.formModal?.escanearCodigoEnVivo();
  }

  async eliminarProducto(producto: Producto): Promise<void> {
    if (
      !(await this.confirmarAccion(
        'Eliminar producto',
        `¿Quieres eliminar “${producto.nombre}”? Solo podrá eliminarse si no tiene movimientos relacionados.`,
        'Eliminar',
      ))
    )
      return;
    try {
      const respuesta = await firstValueFrom(this.api.deleteProducto(producto.id));
      this.productos = this.productos.filter((item) => item.id !== producto.id);
      if (this.sqlite.disponible) {
        try {
          await this.sqlite.eliminarProductoLocal(producto.id);
        } catch (error: unknown) {
          console.error('Producto eliminado en servidor, pero falló SQLite', error);
        }
      }
      await this.mostrarFeedback(respuesta.message, 'success');
    } catch (error: unknown) {
      const mensaje =
        error instanceof HttpErrorResponse && error.status === 409
          ? 'Este producto tiene movimientos asociados y no puede eliminarse.'
          : this.mensajeErrorHttp(error, 'No pudimos eliminar el producto.');
      await this.mostrarFeedback(mensaje, 'danger');
    } finally {
      this.refresh.refresh();
    }
  }

  private productosUnicos(productos: Producto[]): Producto[] {
    const porId = new Map<string, Producto>();
    for (const producto of productos) porId.set(String(producto.id), producto);
    return [...porId.values()];
  }

  private reemplazarPorId<T>(elementos: T[], elemento: T, llave: keyof T): T[] {
    const indice = elementos.findIndex((actual) => String(actual[llave]) === String(elemento[llave]));
    if (indice < 0) return [...elementos, elemento];
    return elementos.map((actual, posicion) => (posicion === indice ? elemento : actual));
  }

  private async mostrarFeedback(mensaje: string, tipo: TipoFeedback): Promise<void> {
    const toast = await this.toastController.create({
      message: mensaje,
      duration: tipo === 'danger' ? 4200 : 3000,
      position: 'top',
      color: tipo,
      cssClass: ['pastel-toast', `toast-${tipo}`],
      buttons: [{ icon: 'close-outline', role: 'cancel' }],
    });
    await toast.present();
  }

  private async confirmarAccion(titulo: string, mensaje: string, confirmar: string): Promise<boolean> {
    return this.dialog.confirm({
      title: titulo,
      message: mensaje,
      type: 'danger',
      icon: 'delete',
      confirmText: confirmar,
      cancelText: 'Cancelar',
    });
  }

  private mensajeErrorHttp(error: unknown, predeterminado: string): string {
    if (!(error instanceof HttpErrorResponse)) return predeterminado;
    if (error.status === 0) return 'No fue posible conectar con el servidor.';
    if (typeof error.error?.message === 'string') return error.error.message;
    return predeterminado;
  }

  trackByProducto(index: number, p: any): string | number {
    return p?.uuid || p?.id || index;
  }
}
