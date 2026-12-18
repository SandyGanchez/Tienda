import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AdminShellComponent } from '../shared/admin-shell/admin-shell.component';
import { ClienteShellComponent } from '../cliente-shared/cliente-shell/cliente-shell.component';
import { ProductCardComponent } from '../shared/product-card/product-card.component';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, ElementRef, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { environment } from '../../environments/environment';
import { ProductoParaCarrito } from '../models/carrito';
import { AuthService } from '../services/auth.service';
import { CarritoService } from '../services/carrito.service';
import { ClienteAuthService } from '../services/cliente-auth.service';
import { ImagenesService } from '../services/imagenes.service';
import { ToastService } from '../shared/ui/toast.service';

export interface ProductoPublico extends ProductoParaCarrito {
  uuid?: string | null;
  tipo?: string | null;
  marca?: string | { id?: string | null; nombre?: string | null } | null;
  categoria?: string | { id?: string | null; nombre?: string | null } | null;
  stockMinimo?: number | null;
}

@Component({
  selector: 'app-catalogo',
  templateUrl: './catalogo.page.html',
  styleUrls: ['./catalogo.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, AdminShellComponent, ClienteShellComponent, ProductCardComponent],
})
export class CatalogoPage implements OnInit, OnDestroy {
  productos: ProductoPublico[] = [];
  productosFiltrados: ProductoPublico[] = [];
  productosVisibles: ProductoPublico[] = [];
  busqueda = '';
  categoria = 'todas';
  marca = 'todas';
  cargando = true;
  errorCarga = false;

  readonly TAMANO_LOTE = 16;
  limiteLote = 16;
  private observer?: IntersectionObserver;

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
  private readonly http = inject(HttpClient);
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

  get categorias(): string[] {
    return this.valoresUnicos(this.productos.map((producto) => this.obtenerNombreCategoria(producto)));
  }

  get marcas(): string[] {
    return this.valoresUnicos(this.productos.map((producto) => this.obtenerNombreMarca(producto)));
  }

  trackByProducto(index: number, producto: ProductoPublico): string | number {
    return producto.uuid || (producto as any).id || index;
  }

  ngOnInit(): void {
    this.cargarProductos();
  }

  ngOnDestroy(): void {
    this.destruirObservador();
  }

  cargarProductos(): void {
    this.cargando = true;
    this.errorCarga = false;
    this.http.get<ProductoPublico[]>(`${environment.API_BASE_URL}/public/productos`).subscribe({
      next: (productos) => {
        this.productos = Array.isArray(productos) ? productos : [];
        this.actualizarFiltros();
        this.cargando = false;
      },
      error: () => {
        this.productos = [];
        this.actualizarFiltros();
        this.errorCarga = true;
        this.cargando = false;
      },
    });
  }

  actualizarFiltros(): void {
    const termino = this.busqueda.trim().toLocaleLowerCase('es-MX');
    this.productosFiltrados = this.productos.filter((producto) => {
      const catNombre = this.obtenerNombreCategoria(producto);
      const marcaNombre = this.obtenerNombreMarca(producto);

      const coincideTexto =
        !termino ||
        [producto.nombre, marcaNombre, catNombre].some((valor) =>
          valor ? valor.toLocaleLowerCase('es-MX').includes(termino) : false,
        );
      const coincideCategoria = this.categoria === 'todas' || catNombre === this.categoria;
      const coincideMarca = this.marca === 'todas' || marcaNombre === this.marca;
      return coincideTexto && coincideCategoria && coincideMarca;
    });

    this.limiteLote = this.TAMANO_LOTE;
    this.productosVisibles = this.productosFiltrados.slice(0, this.limiteLote);
  }

  cargarMasProductos(): void {
    if (this.productosVisibles.length >= this.productosFiltrados.length) return;
    this.limiteLote += this.TAMANO_LOTE;
    this.productosVisibles = this.productosFiltrados.slice(0, this.limiteLote);
    this.cdr.markForCheck();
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

  onBusquedaChange(): void {
    this.actualizarFiltros();
  }

  imagen(ruta: string | null): string | null {
    return this.imagenes.resolver(ruta);
  }

  disponible(producto: ProductoPublico): boolean {
    return Number(producto.existencia ?? 0) > 0;
  }

  seleccionarCategoria(categoria: string): void {
    if (categoria === 'todas') {
      this.categoria = 'todas';
    } else {
      const encontrada = this.categorias.find((c) => c.toLowerCase().includes(categoria.toLowerCase()));
      this.categoria = encontrada || categoria;
    }
    this.actualizarFiltros();
  }

  limpiarFiltros(): void {
    this.busqueda = '';
    this.categoria = 'todas';
    this.marca = 'todas';
    this.actualizarFiltros();
  }

  async agregar(producto: ProductoPublico): Promise<void> {
    const agregado = this.carrito.agregar(producto);
    const toast = await this.toastController.create({
      message: agregado ? `${producto.nombre} se agregó al carrito.` : 'No hay más existencia disponible para agregar.',
      duration: 1800,
      position: 'bottom',
      color: agregado ? 'success' : 'warning',
    });
    await toast.present();
  }

  private obtenerNombreCategoria(producto: ProductoPublico): string | null {
    if (!producto.categoria) return null;
    if (typeof producto.categoria === 'string') return producto.categoria.trim() || null;
    return producto.categoria.nombre?.trim() || null;
  }

  private obtenerNombreMarca(producto: ProductoPublico): string | null {
    if (!producto.marca) return null;
    if (typeof producto.marca === 'string') return producto.marca.trim() || null;
    return producto.marca.nombre?.trim() || null;
  }

  private valoresUnicos(valores: Array<string | null | undefined>): string[] {
    return [...new Set(valores.filter((valor): valor is string => Boolean(valor)))].sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
  }
}
