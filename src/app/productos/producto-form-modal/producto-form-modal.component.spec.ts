import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Categoria } from '../../models/categoria';
import { Marca } from '../../models/marca';
import { Producto } from '../../models/productos';
import { CatalogosService } from '../../services/catalogos.service';
import { ProductosService } from '../../services/productos.service';
import { ScanFeedbackService } from '../../services/scan-feedback.service';
import { SqliteService } from '../../services/sqlite.service';
import { SyncService } from '../../services/sync.service';
import { ToastService } from '../../shared/ui/toast.service';
import { ZonelessRefreshService } from '../../services/zoneless-refresh.service';
import { ProductoFormModalComponent } from './producto-form-modal.component';

const productoBase: Producto = {
  id: '1',
  nombre: 'Jugo de Naranja',
  precioVenta: 25,
  costo: 15,
  existencia: 10,
  stockMinimo: 2,
  tamano: '500 ml',
  presentacion: 'Botella',
  tipo: 'Bebida',
  codigoQR: 'QR-001',
  sku: 'SKU-001',
  imagen: null,
  idCat: '1',
  idMarca: '1',
  categoria: { id: '1', nombre: 'Bebidas' },
  marca: { id: '1', nombre: 'Del Valle' },
  activo: true,
};

describe('ProductoFormModalComponent', () => {
  let fixture: ComponentFixture<ProductoFormModalComponent>;
  let component: ProductoFormModalComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProductoFormModalComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ProductosService,
          useValue: { resolverImagenProducto: jasmine.createSpy('resolverImagenProducto').and.returnValue(null) },
        },
        { provide: CatalogosService, useValue: {} },
        { provide: SqliteService, useValue: { disponible: false } },
        { provide: ScanFeedbackService, useValue: { preparar: jasmine.createSpy('preparar') } },
        { provide: SyncService, useValue: { estadoConexion: () => ({ conectado: true }) } },
        {
          provide: ToastService,
          useValue: { create: jasmine.createSpy('create').and.resolveTo({ present: async () => {} }) },
        },
        { provide: ZonelessRefreshService, useValue: { refresh: jasmine.createSpy('refresh') } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ProductoFormModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('inicializa el formulario vacío al abrirse en modo creación', () => {
    const marcas = [{ id: '1', nombre: 'Del Valle' }] as Marca[];
    const categorias = [{ id: '1', nombre: 'Bebidas' }] as Categoria[];
    component.marcas = marcas;
    component.categorias = categorias;
    component.producto = null;
    component.isOpen = true;
    component.ngOnChanges({
      isOpen: { currentValue: true, previousValue: false, firstChange: false, isFirstChange: () => false },
      marcas: { currentValue: marcas, previousValue: [], firstChange: true, isFirstChange: () => true },
      categorias: { currentValue: categorias, previousValue: [], firstChange: true, isFirstChange: () => true },
    });

    expect(component.productoEditandoId).toBeNull();
    expect(component.formProducto.nombre).toBe('');
    expect(component.marcasOpciones).toEqual(marcas);
    expect(component.categoriasOpciones).toEqual(categorias);
  });

  it('carga los datos del producto al editar y permite cerrar el modal', () => {
    component.producto = productoBase;
    component.isOpen = true;
    component.ngOnChanges({
      producto: { currentValue: productoBase, previousValue: null, firstChange: true, isFirstChange: () => true },
    });

    expect(component.productoEditandoId).toBe('1');
    expect(component.formProducto.nombre).toBe('Jugo de Naranja');
    expect(component.formProducto.idCat).toBe('1');
    expect(component.formProducto.idMarca).toBe('1');

    const cerrar = spyOn(component.closed, 'emit');
    component.onCancelar();
    expect(cerrar).toHaveBeenCalled();
  });
});
