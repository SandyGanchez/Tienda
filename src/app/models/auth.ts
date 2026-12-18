export const ROLES_EMPLEADO = ['ADMINISTRADOR', 'CAJERO'] as const;
export type Rol = (typeof ROLES_EMPLEADO)[number];

export const OFFLINE_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function esRolValido(valor: unknown): valor is Rol {
  return typeof valor === 'string' && (ROLES_EMPLEADO as readonly string[]).includes(valor);
}

export interface EmpleadoSesion {
  id: string;
  idEmp?: string | number;
  nombre: string;
  nombreEmp: string | null;
  apellidoPatEmp: string | null;
  apellidoMatEmp: string | null;
  correo: string;
  telefono: string | null;
  fechaIngreso: string | null;
  fotoPerfil: string | null;
  cargoId: string;
  idCargo?: string | number;
  cargo: Rol;
  sucursalId: string;
  idSuc?: string | number;
  nombreSuc: string | null;
  estadoEmp: boolean;
  estado?: boolean;
}

export interface AuthSessionOnline {
  modo: 'online';
  token: string;
  empleado: EmpleadoSesion;
}

export interface AuthSessionOffline {
  modo: 'offline';
  empleado: EmpleadoSesion;
  expiraEn: string;
}

export type AuthSession = AuthSessionOnline | AuthSessionOffline;
