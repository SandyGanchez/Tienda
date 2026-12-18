import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  CatalogoPublicoService,
  PaginaCatalogoPublico,
  ProductoCatalogoPublico,
} from '../services/catalogo-publico.service';
import { CatalogoPage } from './catalogo.page';

function producto(id: string, nombre: string): ProductoCatalogoPublico {
  return {
    id,
    nombre,
    precioVenta: 25,
    existencia: 10,
    imagen: null,
    tamano: '500 ml',
    presentacion: 'Botella',
    categoria: { id: 'cat-1', nombre: 'Bebidas' },
    marca: { id: 'marca-1', nombre: 'Del Valle' },
  };
}

function pagina(overrides: Partial<PaginaCatalogoPublico> = {}): PaginaCatalogoPublico {
  return {
    items: [],
    nextCursor: null,
    hasMore: false,
    categorias: [{ id: 'cat-1', nombre: 'Bebidas' }],
    ...overrides,
  };
}

describe('CatalogoPage · paginación backend', () => {
  let fixture: ComponentFixture<CatalogoPage>;
  let component: CatalogoPage;
  let obtenerPagina: jasmine.Spy;

  async function configurar(respuestas: PaginaCatalogoPublico[]): Promise<void> {
    obtenerPagina = jasmine.createSpy('obtenerPagina').and.callFake(() => of(respuestas.shift() || pagina()));
    await TestBed.configureTestingModule({
      imports: [CatalogoPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: CatalogoPublicoService, useValue: { obtenerPagina } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CatalogoPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('carga la primera página con limit y acumula categorías del backend', async () => {
    await configurar([
      pagina({
        items: [producto('1', 'Jugo'), producto('2', 'Agua')],
        nextCursor: 'cursor-2',
        hasMore: true,
      }),
    ]);

    expect(obtenerPagina).toHaveBeenCalledWith({ limit: 16, cursor: null, q: '', idCat: null });
    expect(component.productos.map((item) => item.nombre)).toEqual(['Jugo', 'Agua']);
    expect(component.hayMas).toBeTrue();
    expect(component.nextCursor).toBe('cursor-2');
    expect(component.categorias).toEqual([{ id: 'cat-1', nombre: 'Bebidas' }]);
    expect(component.cargando).toBeFalse();
  });

  it('carga la siguiente página con el cursor y deduplica productos', async () => {
    await configurar([
      pagina({ items: [producto('1', 'Jugo')], nextCursor: 'cursor-2', hasMore: true }),
      pagina({
        items: [producto('1', 'Jugo'), producto('2', 'Agua')],
        nextCursor: null,
        hasMore: false,
        categorias: [],
      }),
    ]);

    component.cargarMasProductos();

    expect(obtenerPagina).toHaveBeenCalledTimes(2);
    expect(obtenerPagina.calls.mostRecent().args[0]).toEqual({
      limit: 16,
      cursor: 'cursor-2',
      q: '',
      idCat: null,
    });
    expect(component.productos.map((item) => item.id)).toEqual(['1', '2']);
    expect(component.categorias).toEqual([{ id: 'cat-1', nombre: 'Bebidas' }]);
    expect(component.hayMas).toBeFalse();
    expect(component.cargandoMas).toBeFalse();
  });

  it('aplica debounce a la búsqueda y reinicia la paginación contra el backend', async () => {
    await configurar([
      pagina({ items: [producto('1', 'Jugo')], nextCursor: 'cursor-2', hasMore: true }),
      pagina({ items: [producto('3', 'Galletas')] }),
    ]);
    jasmine.clock().install();
    try {
      component.busqueda = 'galletas';
      component.onBusquedaChange();
      expect(obtenerPagina).toHaveBeenCalledTimes(1);

      jasmine.clock().tick(299);
      expect(obtenerPagina).toHaveBeenCalledTimes(1);

      jasmine.clock().tick(1);
      expect(obtenerPagina).toHaveBeenCalledTimes(2);
      expect(obtenerPagina.calls.mostRecent().args[0]).toEqual({
        limit: 16,
        cursor: null,
        q: 'galletas',
        idCat: null,
      });
      expect(component.productos.map((item) => item.nombre)).toEqual(['Galletas']);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('usa el id de categoría seleccionado como filtro backend', async () => {
    await configurar([pagina({ items: [producto('1', 'Jugo')] }), pagina({ items: [producto('2', 'Agua')] })]);

    component.seleccionarCategoria({ id: 'cat-1', nombre: 'Bebidas' });

    expect(obtenerPagina.calls.mostRecent().args[0]).toEqual({
      limit: 16,
      cursor: null,
      q: '',
      idCat: 'cat-1',
    });
  });
});
