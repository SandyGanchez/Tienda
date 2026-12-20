import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ClienteAdmin } from '../models/cliente';
import { ClientesPage } from './clientes.page';

const CLIENTES: ClienteAdmin[] = [
  {
    id: '10',
    nombreCompleto: 'Martha González Ruiz',
    nombre: 'Martha',
    apellidoPat: 'González',
    apellidoMat: 'Ruiz',
    correo: 'martha@ejemplo.com',
    telefono: '7771234567',
    direccion: 'Av. Reforma 123',
    notas: null,
    saldoDeudor: 820,
    limiteCredito: 1500,
    ultimoAbono: null,
    ultimoCargo: '2026-12-16T10:00:00.000Z',
    estado: true,
    fechaRegistro: '2026-01-10T10:00:00.000Z',
    ultimoAcceso: null,
    esClienteApp: false,
    fotoPerfil: null,
  },
  {
    id: '11',
    nombreCompleto: 'Pedro Ramírez',
    nombre: 'Pedro',
    apellidoPat: 'Ramírez',
    apellidoMat: null,
    correo: null,
    telefono: '7779876543',
    direccion: null,
    notas: null,
    saldoDeudor: 0,
    limiteCredito: null,
    ultimoAbono: null,
    ultimoCargo: null,
    estado: false,
    fechaRegistro: '2026-02-11T10:00:00.000Z',
    ultimoAcceso: null,
    esClienteApp: false,
    fotoPerfil: null,
  },
  {
    id: '12',
    nombreCompleto: 'Ana López',
    nombre: 'Ana',
    apellidoPat: 'López',
    apellidoMat: null,
    correo: 'ana@gmail.com',
    telefono: '7771112233',
    direccion: null,
    notas: null,
    saldoDeudor: 150,
    limiteCredito: 500,
    ultimoAbono: null,
    ultimoCargo: '2026-12-18T10:00:00.000Z',
    estado: true,
    fechaRegistro: '2026-03-12T10:00:00.000Z',
    ultimoAcceso: '2026-12-18T08:00:00.000Z',
    esClienteApp: true,
    fotoPerfil: null,
  },
];

describe('ClientesPage', () => {
  let component: ClientesPage;
  let fixture: ComponentFixture<ClientesPage>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ClientesPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ClientesPage);
    component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.match((req) => req.url.endsWith('/public/tienda')).forEach((req) => req.flush([]));
    httpMock
      .match((req) => req.url.endsWith('/clientes') && req.method === 'GET')
      .forEach((req) => req.flush(CLIENTES));
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('carga los clientes y calcula las métricas del directorio', () => {
    expect(component.cargando).toBe(false);
    expect(component.clientes.length).toBe(3);
    expect(component.totalClientes).toBe(3);
    expect(component.clientesActivos).toBe(2);
    expect(component.clientesInactivos).toBe(1);
    expect(component.clientesConAdeudo).toBe(2);
  });

  it('filtra por estado, adeudo y búsqueda normalizada', () => {
    component.seleccionarFiltro('activos');
    expect(component.filtrados.map((c) => c.nombre)).toEqual(['Ana', 'Martha']);

    component.seleccionarFiltro('inactivos');
    expect(component.filtrados.map((c) => c.nombre)).toEqual(['Pedro']);

    component.seleccionarFiltro('con-deuda');
    expect(component.filtrados.map((c) => c.nombre)).toEqual(['Ana', 'Martha']);

    component.seleccionarFiltro('todos');
    component.busqueda = 'marquez';
    expect(component.filtrados).toEqual([]);

    component.busqueda = 'gonzalez ruiz';
    expect(component.filtrados.map((c) => c.nombre)).toEqual(['Martha']);

    component.busqueda = '777987';
    expect(component.filtrados.map((c) => c.nombre)).toEqual(['Pedro']);

    component.limpiarFiltros();
    expect(component.filtrosActivos).toBe(false);
    expect(component.filtrados.length).toBe(3);
  });

  it('abre el modal en modo creación y edición', () => {
    component.nuevo();
    expect(component.modal).toBe(true);
    expect(component.editando).toBeNull();

    component.cerrarModal();
    expect(component.modal).toBe(false);

    component.editar(CLIENTES[0]);
    expect(component.modal).toBe(true);
    expect(component.editando?.id).toBe('10');
  });

  it('muestra estado de error y permite reintentar la carga', async () => {
    component.clientes = [];
    const promesa = component.cargarClientes();
    httpMock
      .expectOne((req) => req.url.endsWith('/clientes'))
      .flush({ message: 'Error' }, { status: 500, statusText: 'Server Error' });
    await promesa;
    fixture.detectChanges();

    expect(component.errorCarga).toBe(true);

    const reintento = component.cargarClientes();
    httpMock.expectOne((req) => req.url.endsWith('/clientes')).flush(CLIENTES);
    await reintento;
    expect(component.errorCarga).toBe(false);
    expect(component.clientes.length).toBe(3);
  });
});
