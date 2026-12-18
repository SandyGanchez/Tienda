import { idSucursalSesion } from '../config/sucursal';
import { EmpleadoSesion, resolverRolEmpleado } from '../types/auth.types';

export interface EmpleadoSesionInput {
  idEmp: number;
  idSuc?: number | null;
  idCargo?: number | null;
  nombreEmp?: string;
  apellidoPatEmp?: string | null;
  apellidoMatEmp?: string | null;
  correoEmp?: string;
  telefono?: string | null;
  fechaIngreso?: string | null;
  fotoPerfil?: string | null;
  nombreSuc?: string | null;
  estadoEmp?: boolean;
  cargo?: unknown;
  cargoNombre?: unknown;
}

/**
 * Construye la sesión segura de un empleado a partir del registro de DynamoDB.
 * Devuelve `null` si el empleado no tiene un rol autorizado; nunca asume ADMINISTRADOR.
 */
export function construirEmpleadoSesion(empleado: EmpleadoSesionInput | null | undefined): EmpleadoSesion | null {
  if (!empleado) return null;
  const cargo = resolverRolEmpleado(empleado);
  if (!cargo) return null;

  const idEmp = Number(empleado.idEmp);
  const idCargo = Number(empleado.idCargo) || 0;
  const idSuc = idSucursalSesion(empleado.idSuc);

  return {
    id: undefined,
    idEmp,
    nombre: [empleado.nombreEmp, empleado.apellidoPatEmp, empleado.apellidoMatEmp].filter(Boolean).join(' '),
    nombreEmp: empleado.nombreEmp || '',
    apellidoPatEmp: empleado.apellidoPatEmp || null,
    apellidoMatEmp: empleado.apellidoMatEmp || null,
    correo: empleado.correoEmp || '',
    telefono: empleado.telefono || null,
    fechaIngreso: empleado.fechaIngreso ? new Date(empleado.fechaIngreso) : null,
    fotoPerfil: empleado.fotoPerfil || null,
    idCargo,
    cargo,
    idSuc,
    nombreSuc: empleado.nombreSuc || null,
    estadoEmp: Boolean(empleado.estadoEmp),
  };
}
