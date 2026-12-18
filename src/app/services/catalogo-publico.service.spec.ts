import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { CatalogoPublicoService } from './catalogo-publico.service';

describe('CatalogoPublicoService', () => {
  let service: CatalogoPublicoService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CatalogoPublicoService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('envía limit por defecto y omite filtros vacíos', () => {
    service.obtenerPagina().subscribe();
    const req = http.expectOne((r) => r.url === `${environment.API_BASE_URL}/public/productos`);
    expect(req.request.params.get('limit')).toBe('16');
    expect(req.request.params.has('cursor')).toBeFalse();
    expect(req.request.params.has('q')).toBeFalse();
    expect(req.request.params.has('idCat')).toBeFalse();
    req.flush({ items: [], nextCursor: null, hasMore: false, categorias: [] });
  });

  it('envía cursor, búsqueda normalizada y filtros de categoría/marca', () => {
    service
      .obtenerPagina({ limit: 10, cursor: 'cursor-2', q: '  jugo  ', idCat: 'cat-1', idMarca: 'marca-2' })
      .subscribe();
    const req = http.expectOne((r) => r.url === `${environment.API_BASE_URL}/public/productos`);
    expect(req.request.params.get('limit')).toBe('10');
    expect(req.request.params.get('cursor')).toBe('cursor-2');
    expect(req.request.params.get('q')).toBe('jugo');
    expect(req.request.params.get('idCat')).toBe('cat-1');
    expect(req.request.params.get('idMarca')).toBe('marca-2');
    req.flush({ items: [], nextCursor: null, hasMore: false, categorias: [] });
  });
});
