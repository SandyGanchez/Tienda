import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClienteAdmin } from '../../models/cliente';
import { ClienteModalComponent } from './cliente-modal.component';

const CLIENTE_EDICION: ClienteAdmin = {
  id: '10',
  nombreCompleto: 'Lucía Hernández',
  nombre: 'Lucía',
  apellidoPat: 'Hernández',
  apellidoMat: null,
  correo: 'lucia@ejemplo.com',
  telefono: '7775551234',
  direccion: 'Calle Nueva 45',
  notas: 'Vecina',
  saldoDeudor: 250,
  limiteCredito: 1200,
  ultimoAbono: null,
  ultimoCargo: null,
  estado: true,
  fechaRegistro: '2026-12-19T10:00:00.000Z',
  ultimoAcceso: null,
  esClienteApp: false,
  fotoPerfil: null,
};

describe('ClienteModalComponent', () => {
  let fixture: ComponentFixture<ClienteModalComponent>;
  let component: ClienteModalComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ClienteModalComponent] }).compileComponents();
    fixture = TestBed.createComponent(ClienteModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('valida campos y no emite cuando el formulario es inválido', () => {
    const emitido = spyOn(component.saved, 'emit');
    component.form = {
      nombreCliente: 'A',
      telefono: '123',
      correoCliente: 'no-es-correo',
      limiteCredito: -1,
      deudaInicial: -5,
    };

    component.onSave();

    expect(component.errorNombre).toBeTruthy();
    expect(component.errorTelefono).toBeTruthy();
    expect(component.errorCorreo).toBeTruthy();
    expect(component.errorLimite).toBeTruthy();
    expect(component.errorDeuda).toBeTruthy();
    expect(emitido).not.toHaveBeenCalled();
  });

  it('emite el payload normalizado en modo creación incluyendo deuda inicial', () => {
    component.isOpen = true;
    component.ngOnChanges({
      isOpen: { currentValue: true, previousValue: false, firstChange: false, isFirstChange: () => false },
    });
    component.form = {
      nombreCliente: ' Lucía ',
      apellidoPatCliente: ' Hernández ',
      apellidoMatCliente: '',
      telefono: '777 555 1234',
      correoCliente: ' LUCIA@Ejemplo.com ',
      limiteCredito: 1200,
      deudaInicial: 250,
      direccion: ' Calle Nueva 45 ',
      notas: ' Vecina ',
    };
    const emitido = spyOn(component.saved, 'emit');

    component.onSave();

    expect(emitido).toHaveBeenCalledWith({
      nombreCliente: 'Lucía',
      apellidoPatCliente: 'Hernández',
      apellidoMatCliente: undefined,
      telefono: '7775551234',
      correoCliente: 'LUCIA@Ejemplo.com',
      limiteCredito: 1200,
      direccion: 'Calle Nueva 45',
      notas: 'Vecina',
      deudaInicial: 250,
    });
  });

  it('carga los datos al editar y emite sin deuda inicial', () => {
    component.clienteEditar = CLIENTE_EDICION;
    component.isOpen = true;
    component.ngOnChanges({
      isOpen: { currentValue: true, previousValue: false, firstChange: false, isFirstChange: () => false },
      clienteEditar: {
        currentValue: CLIENTE_EDICION,
        previousValue: null,
        firstChange: true,
        isFirstChange: () => true,
      },
    });

    expect(component.esEdicion).toBe(true);
    expect(component.titulo).toBe('Editar cliente');
    expect(component.form.nombreCliente).toBe('Lucía');
    expect(component.form.apellidoPatCliente).toBe('Hernández');
    expect(component.form.telefono).toBe('7775551234');
    expect(component.form.correoCliente).toBe('lucia@ejemplo.com');
    expect(component.form.limiteCredito).toBe(1200);
    expect(component.form.deudaInicial).toBeNull();
    expect(component.form.direccion).toBe('Calle Nueva 45');
    expect(component.form.notas).toBe('Vecina');

    const emitido = spyOn(component.saved, 'emit');
    component.onSave();

    expect(emitido).toHaveBeenCalledWith(
      jasmine.objectContaining({
        nombreCliente: 'Lucía',
        apellidoPatCliente: 'Hernández',
        telefono: '7775551234',
        correoCliente: 'lucia@ejemplo.com',
        limiteCredito: 1200,
        direccion: 'Calle Nueva 45',
        notas: 'Vecina',
      }),
    );
    expect(emitido.calls.mostRecent().args[0]?.deudaInicial).toBeUndefined();
  });
});
