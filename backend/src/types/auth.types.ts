export const ROLES_EMPLEADO = ['ADMINISTRADOR', 'CAJERO'] as const;
export type RolEmpleado = (typeof ROLES_EMPLEADO)[number];

export function esRolEmpleado(valor: unknown): valor is RolEmpleado {
  return typeof valor === 'string' && (ROLES_EMPLEADO as readonly string[]).includes(valor);
}

/**
 * Resuelve el rol del empleado sin aplicar nunca un privilegio por defecto.
 * Acepta `cargoNombre` (nombre del cargo) o `cargo` (string o entidad con nombreCargo).
 */
export function resolverRolEmpleado(
  empleado: { cargoNombre?: unknown; cargo?: unknown } | null | undefined,
): RolEmpleado | null {
  if (!empleado) return null;
  const cargo = empleado.cargo as { nombreCargo?: unknown } | string | null | undefined;
  const candidato =
    typeof empleado.cargoNombre === 'string'
      ? empleado.cargoNombre
      : typeof cargo === 'string'
        ? cargo
        : cargo && typeof cargo === 'object' && typeof cargo.nombreCargo === 'string'
          ? cargo.nombreCargo
          : null;
  if (!candidato) return null;
  const normalizado = candidato.trim().toUpperCase();
  return esRolEmpleado(normalizado) ? normalizado : null;
}

export interface EmpleadoSesion {
  id?: string | null;
  idEmp: number;
  nombre: string;
  nombreEmp: string;
  apellidoPatEmp: string | null;
  apellidoMatEmp: string | null;
  correo: string;
  telefono: string | null;
  fechaIngreso: Date | null;
  fotoPerfil: string | null;
  idCargo: number;
  cargoId?: string | null;
  cargo: string | null;
  idSuc: number;
  sucursalId?: string | null;
  nombreSuc: string | null;
  estadoEmp: boolean;
}

export interface ClienteSesion {
  id?: string | null;
  idCliente: number;
  nombre: string;
  nombreCliente?: string;
  apellidoPat: string | null;
  apellidoPatCliente?: string | null;
  apellidoMat: string | null;
  apellidoMatCliente?: string | null;
  correo: string;
  correoCliente?: string;
  fotoPerfil: string | null;
  estadoCliente: boolean;
  fechaRegistro: Date | null;
  ultimoAcceso: Date | null;
  rol: 'CLIENTE';
}

export interface JwtPayloadEmpleado {
  sub: string;
  tipo: 'EMPLEADO';
  iat?: number;
  exp?: number;
  iss?: string;
}

export interface JwtPayloadCliente {
  sub: string;
  tipo: 'CLIENTE';
  iat?: number;
  exp?: number;
  iss?: string;
}

export type AnyJwtPayload = JwtPayloadEmpleado | JwtPayloadCliente;
