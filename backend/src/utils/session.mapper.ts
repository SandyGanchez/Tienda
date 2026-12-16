import { EmpleadoSesion, resolverRolEmpleado } from '../types/auth.types';

/**
 * Construye la sesión segura de un empleado a partir del registro de DynamoDB.
 * Devuelve `null` si el empleado no tiene un rol autorizado; nunca asume ADMINISTRADOR.
 */
export function construirEmpleadoSesion(empleado: any): EmpleadoSesion | null {
  if (!empleado) return null;
  const cargo = resolverRolEmpleado(empleado);
  if (!cargo) return null;

  return {
    idEmp: Number(empleado.idEmp),
    nombre: [empleado.nombreEmp, empleado.apellidoPatEmp, empleado.apellidoMatEmp].filter(Boolean).join(' '),
    nombreEmp: empleado.nombreEmp || '',
    apellidoPatEmp: empleado.apellidoPatEmp || null,
    apellidoMatEmp: empleado.apellidoMatEmp || null,
    correo: empleado.correoEmp || '',
    telefono: empleado.telefono || null,
    fechaIngreso: null,
    fotoPerfil: empleado.fotoPerfil || null,
    idCargo: empleado.idCargo || 1,
    cargo,
    idSuc: empleado.idSuc || 1,
    nombreSuc: empleado.nombreSuc || 'Doña paty',
    estadoEmp: Boolean(empleado.estadoEmp),
  };
}
