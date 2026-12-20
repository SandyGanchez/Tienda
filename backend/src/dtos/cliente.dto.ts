import { encodeId } from '../utils/formatters';
import { correoVisible, nombreCompletoCliente } from '../utils/clientes';
import type { ClienteRegistroEntity } from '../db/repositories/cliente.repository';

export interface ClienteAdminDto {
  id: string | null;
  nombreCompleto: string;
  nombre: string;
  apellidoPat: string | null;
  apellidoMat: string | null;
  correo: string | null;
  telefono: string | null;
  direccion: string | null;
  notas: string | null;
  saldoDeudor: number;
  limiteCredito: number | null;
  ultimoAbono: string | null;
  ultimoCargo: string | null;
  estado: boolean;
  fechaRegistro: string | null;
  ultimoAcceso: string | null;
  esClienteApp: boolean;
  fotoPerfil: string | null;
}

export function toClienteAdminDto(cliente: ClienteRegistroEntity | null): ClienteAdminDto | null {
  if (!cliente) return null;
  return {
    id: encodeId(cliente.idCliente),
    nombreCompleto: nombreCompletoCliente(cliente),
    nombre: cliente.nombreCliente,
    apellidoPat: cliente.apellidoPatCliente || null,
    apellidoMat: cliente.apellidoMatCliente || null,
    correo: correoVisible(cliente.correoCliente),
    telefono: cliente.telefono || null,
    direccion: cliente.direccion || null,
    notas: cliente.notas || null,
    saldoDeudor: Number(cliente.saldoDeudor || 0),
    limiteCredito:
      cliente.limiteCredito !== null && cliente.limiteCredito !== undefined ? Number(cliente.limiteCredito) : null,
    ultimoAbono: cliente.ultimoAbono || null,
    ultimoCargo: cliente.ultimoCargo || null,
    estado: cliente.estadoCliente !== false,
    fechaRegistro: cliente.fechaRegistro || cliente.createdAt || null,
    ultimoAcceso: cliente.ultimoAcceso || null,
    esClienteApp: Boolean(cliente.googleSub),
    fotoPerfil: cliente.fotoPerfil || null,
  };
}

export function toClientesAdminDto(clientes: ClienteRegistroEntity[]): ClienteAdminDto[] {
  return (clientes || [])
    .map((cliente) => toClienteAdminDto(cliente))
    .filter((cliente): cliente is ClienteAdminDto => cliente !== null);
}
