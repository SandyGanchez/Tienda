export const ROLES_EMPLEADO = ['ADMINISTRADOR', 'CAJERO'] as const;
export type Rol = (typeof ROLES_EMPLEADO)[number];

export const ROL_ADMINISTRADOR: Rol = 'ADMINISTRADOR';
export const ROL_CAJERO: Rol = 'CAJERO';

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === 'string' && (ROLES_EMPLEADO as readonly string[]).includes(valor);
}

export interface EmpleadoConCargo {
  cargoNombre?: unknown;
  cargo?: unknown;
}

/**
 * Resuelve el rol del empleado sin aplicar nunca un privilegio por defecto.
 * Acepta `cargoNombre` (nombre del cargo) o `cargo` (string o entidad con nombreCargo).
 */
export function resolverRolEmpleado(empleado: EmpleadoConCargo | null | undefined): Rol | null {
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
  return esRol(normalizado) ? normalizado : null;
}
