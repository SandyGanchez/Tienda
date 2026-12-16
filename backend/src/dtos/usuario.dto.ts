import { encodeId } from '../utils/formatters';

export interface EmpleadoDtoInput {
  idEmp?: number;
  nombreEmp?: string;
  apellidoPatEmp?: string | null;
  apellidoMatEmp?: string | null;
  correoEmp?: string;
  correo?: string;
  telefono?: string | null;
  fechaIngreso?: string | null;
  fotoPerfil?: string | null;
  estadoEmp?: boolean;
  cargo?: string | { nombreCargo?: string; sucursal?: { nombreSuc?: string } } | null;
  nombreSuc?: string | null;
}

export interface EmpleadoDto {
  id: string | null;
  nombreCompleto: string;
  nombre: string | undefined;
  apellidoPat: string | null;
  apellidoMat: string | null;
  correo: string | undefined;
  telefono: string | null;
  fechaIngreso: string | null;
  fotoPerfil: string | null;
  estado: boolean;
  cargo: string | null;
  sucursal: string | null;
}

export interface ClienteDtoInput {
  idCliente?: number;
  nombreCliente?: string;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
  correoCliente?: string;
  correo?: string;
  fotoPerfil?: string | null;
  estadoCliente?: boolean;
  fechaRegistro?: string | null;
  ultimoAcceso?: string | null;
}

export interface ClienteDto {
  id: string | null;
  nombreCompleto: string;
  nombre: string | undefined;
  apellidoPat: string | null;
  apellidoMat: string | null;
  correo: string | undefined;
  fotoPerfil: string | null;
  estado: boolean;
  fechaRegistro: string | null;
  ultimoAcceso: string | null;
}

export const toEmpleadoDto = (empleado: EmpleadoDtoInput | null): EmpleadoDto | null => {
  if (!empleado) return null;
  const id = encodeId(empleado.idEmp);
  const cargoNombre =
    typeof empleado.cargo === 'string'
      ? empleado.cargo
      : empleado.cargo && typeof empleado.cargo === 'object'
        ? empleado.cargo.nombreCargo || null
        : null;
  const sucursalNombre =
    typeof empleado.cargo === 'object' && empleado.cargo
      ? empleado.cargo.sucursal?.nombreSuc || empleado.nombreSuc || null
      : empleado.nombreSuc || null;
  return {
    id,
    nombreCompleto: [empleado.nombreEmp, empleado.apellidoPatEmp, empleado.apellidoMatEmp].filter(Boolean).join(' '),
    nombre: empleado.nombreEmp,
    apellidoPat: empleado.apellidoPatEmp || null,
    apellidoMat: empleado.apellidoMatEmp || null,
    correo: empleado.correoEmp || empleado.correo,
    telefono: empleado.telefono || null,
    fechaIngreso: empleado.fechaIngreso || null,
    fotoPerfil: empleado.fotoPerfil || null,
    estado: Boolean(empleado.estadoEmp),
    cargo: cargoNombre,
    sucursal: sucursalNombre,
  };
};

export const toClienteDto = (cliente: ClienteDtoInput | null): ClienteDto | null => {
  if (!cliente) return null;
  const id = encodeId(cliente.idCliente);
  return {
    id,
    nombreCompleto: [cliente.nombreCliente, cliente.apellidoPatCliente, cliente.apellidoMatCliente]
      .filter(Boolean)
      .join(' '),
    nombre: cliente.nombreCliente,
    apellidoPat: cliente.apellidoPatCliente || null,
    apellidoMat: cliente.apellidoMatCliente || null,
    correo: cliente.correoCliente || cliente.correo,
    fotoPerfil: cliente.fotoPerfil || null,
    estado: Boolean(cliente.estadoCliente),
    fechaRegistro: cliente.fechaRegistro || null,
    ultimoAcceso: cliente.ultimoAcceso || null,
  };
};
