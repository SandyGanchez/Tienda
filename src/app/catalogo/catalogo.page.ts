import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AdminShellComponent } from '../shared/admin-shell/admin-shell.component';
import { ClienteShellComponent } from '../cliente-shared/cliente-shell/cliente-shell.component';
import { ProductCardComponent } from '../shared/product-card/product-card.component';
import { ChangeDetectorRef, Component, ElementRef, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { CarritoService } from '../services/carrito.service';
import {
  CatalogoPublicoService,
  CategoriaPublica,
  PaginaCatalogoPublico,
  ProductoCatalogoPublico,
} from '../services/catalogo-publico.service';
import { ClienteAuthService } from '../services/cliente-auth.service';
import { ImagenesService } from '../services/imagenes.service';
import { ToastService } from '../shared/ui/toast.service';

export type ProductoPublico = ProductoCatalogoPublico;

const TAMANO_LOTE = 16;
const DEBOUNCE_BUSQUEDA_MS = 300;

@Component({
  selector: 'app-catalogo',
  templateUrl: './catalogo.page.html',
  styleUrls: ['./catalogo.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, AdminShellComponent, ClienteShellComponent, ProductCardComponent],
})
export class CatalogoPage implements OnInit, OnDestroy {
  productos: ProductoCatalogoPublico[] = [];
  categorias: CategoriaPublica[] = [];
  busqueda = '';
  categoriaSeleccionadaId: string | null = null;
  cargando = true;
  cargandoMas = false;
  errorCarga = false;
  errorCargaMas = false;
  hayMas = false;
  nextCursor: string | null = null;

  private observer?: IntersectionObserver;
  private solicitud?: Subscription;
  private busquedaTimer: ReturnType<typeof setTimeout> | null = null;

  @ViewChild('sentinela') set sentinelaElement(element: ElementRef<HTMLDivElement> | undefined) {
    if (element?.nativeElement) {
      this.iniciarObservador(element.nativeElement);
    } else {
      this.destruirObservador();
    }
  }

  readonly auth = inject(AuthService);
  readonly clienteAuth = inject(ClienteAuthService);
  private readonly carrito = inject(CarritoService);
  private readonly catalogoApi = inject(CatalogoPublicoService);
  private readonly imagenes = inject(ImagenesService);
  private readonly toastController = inject(ToastService);
  private readonly cdr = inject(ChangeDetectorRef);

  get esEmpleado(): boolean {
    return this.auth.estaAutenticado();
  }

  get esAdministrador(): boolean {
    return this.auth.tieneRol('ADMINISTRADOR');
  }

  get nombreCliente(): string | null {
    if (this.auth.sesion?.empleado?.nombre) {
      return this.auth.sesion.empleado.nombre.split(' ')[0];
    }
    return this.clienteAuth.sesion?.cliente.nombre?.split(' ')[0] || null;
  }

  get hayFiltrosActivos(): boolean {
    return Boolean(this.busqueda.trim() || this.categoriaSeleccionadaId);
  }

  trackByProducto(index: number, producto: ProductoCatalogoPublico): string | number {
    return producto.uuid || producto.id || index;
  }

  ngOnInit(): void {
    this.recargarCatalogo();
  }

  ngOnDestroy(): void {
    this.destruirObservador();
    this.cancelarBusquedaProgramada();
    this.solicitud?.unsubscribe();
  }

  recargarCatalogo(): void {
    this.cargarPagina(null, false);
  }

  private cargarPagina(cursor: string | null, append: boolean): void {
    if (append && (this.cargando || this.cargandoMas || !this.hayMas || !this.nextCursor)) return;

    this.solicitud?.unsubscribe();
    if (append) {
      this.cargandoMas = true;
      this.errorCargaMas = false;
    } else {
      this.cargando = true;
      this.cargandoMas = false;
      this.errorCarga = false;
      this.errorCargaMas = false;
      this.hayMas = false;
      this.nextCursor = null;
      this.productos = [];
    }
    this.cdr.markForCheck();

    this.solicitud = this.catalogoApi
      .obtenerPagina({
        limit: TAMANO_LOTE,
        cursor,
        q: this.busqueda,
        idCat: this.categoriaSeleccionadaId,
      })
      .subscribe({
        next: (pagina) => {
          this.aplicarPagina(pagina, append);
          this.cargando = false;
          this.cargandoMas = false;
          this.errorCarga = false;
          this.errorCargaMas = false;
          this.cdr.markForCheck();
        },
        error: () => {
          if (append) {
            this.cargandoMas = false;
            this.errorCargaMas = true;
          } else {
            this.cargando = false;
            this.cargandoMas = false;
            this.errorCarga = true;
            this.productos = [];
            this.nextCursor = null;
            this.hayMas = false;
          }
          this.cdr.markForCheck();
        },
      });
  }

  private aplicarPagina(pagina: PaginaCatalogoPublico, append: boolean): void {
    const nuevos = Array.isArray(pagina?.items) ? pagina.items : [];
    if (append) {
      const existentes = new Set(this.productos.map((producto) => String(producto.id)));
      this.productos = [...this.productos, ...nuevos.filter((producto) => !existentes.has(String(producto.id)))];
    } else {
      const porId = new Map<string, ProductoCatalogoPublico>();
      for (const producto of nuevos) porId.set(String(producto.id), producto);
      this.productos = [...porId.values()];
    }

    this.nextCursor = pagina?.nextCursor || null;
    this.hayMas = Boolean(pagina?.hasMore && this.nextCursor);
    this.aplicarCategorias(pagina?.categorias);
  }

  private aplicarCategorias(categoriasRespuesta: PaginaCatalogoPublico['categorias']): void {
    const validas = (categoriasRespuesta || [])
      .map((categoria) => {
        if (!categoria?.id || !categoria?.nombre) return null;
        return { id: categoria.id, nombre: categoria.nombre.trim() } satisfies CategoriaPublica;
      })
      .filter((categoria): categoria is CategoriaPublica => Boolean(categoria?.nombre))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

    if (validas.length > 0) {
      this.categorias = validas;
      return;
    }
    if (this.categorias.length > 0) return;

    const derivadas = new Map<string, CategoriaPublica>();
    for (const producto of this.productos) {
      const categoria = producto.categoria;
      if (!categoria) continue;
      if (typeof categoria === 'string') {
        const nombre = categoria.trim();
        if (nombre) derivadas.set(nombre, { id: nombre, nombre });
        continue;
      }
      const id = categoria.id ? String(categoria.id) : '';
      const nombre = categoria.nombre?.trim() || '';
      if (id && nombre) derivadas.set(id, { id, nombre });
    }
    this.categorias = [...derivadas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  private iniciarObservador(el: HTMLElement): void {
    this.destruirObservador();
    if (typeof IntersectionObserver === 'undefined') return;
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          this.cargarMasProductos();
        }
      },
      { rootMargin: '300px' },
    );
    this.observer.observe(el);
  }

  private destruirObservador(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = undefined;
    }
  }

  cargarMasProductos(): void {
    if (this.cargando || this.cargandoMas || this.errorCargaMas || !this.hayMas || !this.nextCursor) return;
    this.cargarPagina(this.nextCursor, true);
  }

  reintentarCargaMas(): void {
    if (!this.nextCursor || this.cargandoMas) return;
    this.cargarPagina(this.nextCursor, true);
  }

  onBusquedaChange(): void {
    this.cancelarBusquedaProgramada();
    this.busquedaTimer = setTimeout(() => {
      this.busquedaTimer = null;
      this.recargarCatalogo();
    }, DEBOUNCE_BUSQUEDA_MS);
  }

  private cancelarBusquedaProgramada(): void {
    if (this.busquedaTimer !== null) {
      clearTimeout(this.busquedaTimer);
      this.busquedaTimer = null;
    }
  }

  imagen(ruta: string | null): string | null {
    return this.imagenes.resolver(ruta);
  }

  disponible(producto: ProductoCatalogoPublico): boolean {
    return Number(producto.existencia ?? 0) > 0;
  }

  seleccionarCategoria(categoria: CategoriaPublica | null): void {
    this.categoriaSeleccionadaId = categoria?.id ?? null;
    this.cancelarBusquedaProgramada();
    this.recargarCatalogo();
  }

  seleccionarCategoriaPorNombre(nombre: string): void {
    const buscado = nombre.trim().toLocaleLowerCase('es-MX');
    const encontrada = this.categorias.find((categoria) =>
      categoria.nombre.toLocaleLowerCase('es-MX').includes(buscado),
    );
    if (encontrada) {
      this.seleccionarCategoria(encontrada);
      return;
    }
    this.categoriaSeleccionadaId = null;
    this.busqueda = nombre;
    this.cancelarBusquedaProgramada();
    this.recargarCatalogo();
  }

  limpiarFiltros(): void {
    this.busqueda = '';
    this.categoriaSeleccionadaId = null;
    this.cancelarBusquedaProgramada();
    this.recargarCatalogo();
  }

  async agregar(producto: ProductoCatalogoPublico): Promise<void> {
    const agregado = this.carrito.agregar(producto);
    const toast = await this.toastController.create({
      message: agregado ? `${producto.nombre} se agregó al carrito.` : 'No hay más existencia disponible para agregar.',
      duration: 1800,
      position: 'bottom',
      color: agregado ? 'success' : 'warning',
    });
    await toast.present();
  }
}
