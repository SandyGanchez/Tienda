import { construirEmpleadoSesion } from '../../src/utils/session.mapper';

describe('construirEmpleadoSesion', () => {
  const base = {
    idEmp: 7,
    idSuc: 1,
    idCargo: 2,
    nombreEmp: 'Ana',
    apellidoPatEmp: 'Ruiz',
    apellidoMatEmp: null,
    correoEmp: 'ana@tienda.com',
    telefono: '5550000000',
    fotoPerfil: null,
    nombreSuc: 'Central',
    estadoEmp: true,
  };

  it('rechaza empleados sin rol o con rol no autorizado (sin default ADMINISTRADOR)', () => {
    expect(construirEmpleadoSesion(null)).toBeNull();
    expect(construirEmpleadoSesion({ ...base })).toBeNull();
    expect(construirEmpleadoSesion({ ...base, cargoNombre: 'LIMPIEZA', cargo: 'LIMPIEZA' })).toBeNull();
    expect(construirEmpleadoSesion({ ...base, cargoNombre: '', cargo: null })).toBeNull();
    expect(construirEmpleadoSesion({ ...base, cargo: { nombreCargo: 'OTRO' } })).toBeNull();
  });

  it('acepta roles autorizados desde cargoNombre o entidad cargo', () => {
    const cajero = construirEmpleadoSesion({ ...base, cargoNombre: 'CAJERO', cargo: 'CAJERO' });
    expect(cajero?.cargo).toBe('CAJERO');
    expect(cajero?.idEmp).toBe(7);
    expect(cajero?.estadoEmp).toBe(true);

    const admin = construirEmpleadoSesion({ ...base, cargoNombre: ' administrador ' });
    expect(admin?.cargo).toBe('ADMINISTRADOR');

    const desdeEntidad = construirEmpleadoSesion({ ...base, cargo: { nombreCargo: 'CAJERO' } });
    expect(desdeEntidad?.cargo).toBe('CAJERO');
  });
});
