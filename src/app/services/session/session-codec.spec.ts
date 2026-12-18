import { EmpleadoSesion, OFFLINE_SESSION_TTL_MS } from '../../models/auth';
import {
  crearSesionOffline,
  esSesionOfflineVigente,
  normalizarRespuestaEmpleado,
  normalizarSesionCliente,
  normalizarSesionEmpleado,
} from './session-codec';

const empleadoBase: EmpleadoSesion = {
  id: '1',
  idEmp: 1,
  nombre: 'Ana Ruiz',
  nombreEmp: 'Ana',
  apellidoPatEmp: 'Ruiz',
  apellidoMatEmp: null,
  correo: 'ana@tienda.com',
  telefono: null,
  fechaIngreso: null,
  fotoPerfil: null,
  cargoId: '2',
  cargo: 'CAJERO',
  sucursalId: '1',
  nombreSuc: 'Central',
  estadoEmp: true,
};

describe('Session codec', () => {
  it('migra sesión legacy online y descarta tokens offline falsos', () => {
    const legacy = normalizarSesionEmpleado({ token: 'jwt-real', empleado: empleadoBase });
    expect(legacy?.modo).toBe('online');
    if (legacy?.modo === 'online') expect(legacy.token).toBe('jwt-real');

    expect(normalizarSesionEmpleado({ token: 'offline-token-123', empleado: empleadoBase })).toBeNull();
    expect(normalizarSesionEmpleado({ modo: 'online', token: 'offline-token-123', empleado: empleadoBase })).toBeNull();
  });

  it('normaliza sesión offline vigente y rechaza caducadas o con rol inválido', () => {
    const ahora = Date.parse('2026-12-16T12:00:00.000Z');
    const sesion = crearSesionOffline(empleadoBase, ahora);
    expect(sesion.modo).toBe('offline');
    expect(Date.parse(sesion.expiraEn) - ahora).toBe(OFFLINE_SESSION_TTL_MS);
    expect(esSesionOfflineVigente(sesion, ahora + 1000)).toBe(true);
    expect(esSesionOfflineVigente(sesion, ahora + OFFLINE_SESSION_TTL_MS)).toBe(false);

    expect(normalizarSesionEmpleado(sesion, ahora + 1000)?.modo).toBe('offline');
    expect(normalizarSesionEmpleado(sesion, ahora + OFFLINE_SESSION_TTL_MS + 1)).toBeNull();
    expect(
      normalizarSesionEmpleado(
        { modo: 'offline', empleado: { ...empleadoBase, cargo: 'LIMPIEZA' }, expiraEn: sesion.expiraEn },
        ahora,
      ),
    ).toBeNull();
  });

  it('valida respuestas del backend de empleado y cliente sin aceptar offline-token', () => {
    const empleado = normalizarRespuestaEmpleado({ token: 'jwt-emp', empleado: empleadoBase });
    expect(empleado?.modo).toBe('online');
    expect(normalizarRespuestaEmpleado({ token: 'offline-token-1', empleado: empleadoBase })).toBeNull();
    expect(normalizarRespuestaEmpleado({ token: '', empleado: empleadoBase })).toBeNull();

    const cliente = normalizarSesionCliente({
      token: 'jwt-cli',
      cliente: { id: '10', nombre: 'Luis', correo: 'luis@mail.com' },
    });
    expect(cliente?.modo).toBe('online');
    expect(cliente?.token).toBe('jwt-cli');
    expect(
      normalizarSesionCliente({ token: 'offline-token-1', cliente: { nombre: 'L', correo: 'l@m.com' } }),
    ).toBeNull();
  });

  it('descarta estructuras corruptas o incompletas', () => {
    expect(normalizarSesionEmpleado(null)).toBeNull();
    expect(normalizarSesionEmpleado('texto')).toBeNull();
    expect(normalizarSesionEmpleado({ modo: 'offline', empleado: empleadoBase, expiraEn: 'no-fecha' })).toBeNull();
    expect(normalizarSesionEmpleado({ token: 'jwt', empleado: { ...empleadoBase, cargo: 'ADMIN' } })).toBeNull();
    expect(normalizarSesionCliente(null)).toBeNull();
    expect(normalizarSesionCliente({ token: 'jwt', cliente: null })).toBeNull();
  });
});
