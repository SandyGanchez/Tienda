import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { idSucursalSesion } from '../config/sucursal';
import { encodeId } from './formatters';
import { esRol, type Rol } from '../shared/roles';
import { ClienteSesion, EmpleadoSesion, JwtPayloadCliente, JwtPayloadEmpleado } from '../types/auth.types';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function emitirSesionEmpleado(empleado: { id?: string | null; idEmp?: number }): string {
  if (!env.JWT_SECRET) throw new Error('JWT_SECRET no está configurado');
  const sub = String(empleado.id || empleado.idEmp);
  return jwt.sign({ sub, tipo: 'EMPLEADO' }, env.JWT_SECRET, {
    expiresIn: '24h',
    issuer: 'tienda-api',
  });
}

export function emitirSesionCliente(cliente: { id?: string | null; idCliente?: number }): string {
  if (!env.JWT_SECRET) throw new Error('JWT_SECRET no está configurado');
  const sub = String(cliente.id || cliente.idCliente);
  return jwt.sign({ sub, tipo: 'CLIENTE' }, env.JWT_SECRET, {
    expiresIn: '7d',
    issuer: 'tienda-api',
  });
}

export function verificarToken(token: string): JwtPayloadEmpleado | JwtPayloadCliente {
  if (!env.JWT_SECRET) throw new Error('JWT_SECRET no está configurado');
  return jwt.verify(token, env.JWT_SECRET, { issuer: 'tienda-api' }) as JwtPayloadEmpleado | JwtPayloadCliente;
}

export type CargoSeguroInput =
  | string
  | {
      nombreCargo?: string | null;
      idSuc?: number | string | null;
      sucursal?: { nombreSuc?: string | null } | null;
    }
  | null;

export interface EmpleadoSeguroInput {
  id?: string | number | null;
  idEmp?: string | number;
  idCargo?: string | number | null;
  idSuc?: string | number | null;
  nombre?: string;
  nombreEmp?: string;
  apellidoPatEmp?: string | null;
  apellidoMatEmp?: string | null;
  correo?: string;
  correoEmp?: string;
  telefono?: string | null;
  fechaIngreso?: string | Date | null;
  fotoPerfil?: string | null;
  cargo?: CargoSeguroInput;
  cargoNombre?: string | null;
  nombreSuc?: string | null;
  estadoEmp?: boolean;
}

export function empleadoSeguro(empleado: EmpleadoSeguroInput): EmpleadoSesion {
  const idEmp = Number(empleado.idEmp);
  const idCargo = Number(empleado.idCargo) || 0;
  const cargoEntidad = typeof empleado.cargo === 'object' && empleado.cargo !== null ? empleado.cargo : null;
  const idSuc = idSucursalSesion(empleado.idSuc ?? cargoEntidad?.idSuc);
  const cargoRaw =
    empleado.cargoNombre ?? (typeof empleado.cargo === 'string' ? empleado.cargo : cargoEntidad?.nombreCargo) ?? null;
  const cargo: Rol | null = esRol(cargoRaw) ? cargoRaw : null;
  const nombre =
    empleado.nombre || [empleado.nombreEmp, empleado.apellidoPatEmp, empleado.apellidoMatEmp].filter(Boolean).join(' ');
  const fechaIngreso =
    empleado.fechaIngreso instanceof Date
      ? empleado.fechaIngreso
      : empleado.fechaIngreso
        ? new Date(empleado.fechaIngreso)
        : null;
  return {
    id: encodeId(idEmp),
    idEmp,
    nombre,
    nombreEmp: empleado.nombreEmp || '',
    apellidoPatEmp: empleado.apellidoPatEmp || null,
    apellidoMatEmp: empleado.apellidoMatEmp || null,
    correo: empleado.correoEmp || empleado.correo || '',
    telefono: empleado.telefono || null,
    fechaIngreso,
    fotoPerfil: empleado.fotoPerfil || null,
    idCargo,
    cargoId: encodeId(idCargo),
    cargo,
    idSuc,
    sucursalId: encodeId(idSuc),
    nombreSuc: cargoEntidad?.sucursal?.nombreSuc || empleado.nombreSuc || null,
    estadoEmp: Boolean(empleado.estadoEmp),
  };
}

export interface ClienteSeguroInput {
  idCliente?: string | number;
  nombre?: string;
  nombreCliente?: string;
  apellidoPat?: string | null;
  apellidoPatCliente?: string | null;
  apellidoMat?: string | null;
  apellidoMatCliente?: string | null;
  correo?: string;
  correoCliente?: string;
  fotoPerfil?: string | null;
  estadoCliente?: boolean;
  fechaRegistro?: string | Date | null;
  ultimoAcceso?: string | Date | null;
}

export function clienteSeguro(cliente: ClienteSeguroInput | null | undefined): ClienteSesion | null {
  if (!cliente) return null;
  const idCliente = Number(cliente.idCliente);
  return {
    id: encodeId(idCliente),
    idCliente,
    nombre: cliente.nombreCliente || cliente.nombre || '',
    apellidoPat: cliente.apellidoPatCliente !== undefined ? cliente.apellidoPatCliente : (cliente.apellidoPat ?? null),
    apellidoMat: cliente.apellidoMatCliente !== undefined ? cliente.apellidoMatCliente : (cliente.apellidoMat ?? null),
    correo: cliente.correoCliente || cliente.correo || '',
    fotoPerfil: cliente.fotoPerfil || null,
    estadoCliente: Boolean(cliente.estadoCliente),
    fechaRegistro: cliente.fechaRegistro ? new Date(cliente.fechaRegistro) : null,
    ultimoAcceso: cliente.ultimoAcceso ? new Date(cliente.ultimoAcceso) : null,
    rol: 'CLIENTE',
  };
}
