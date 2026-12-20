import { errorFuncional, idValido } from '../../utils/formatters';
import { aCentavos, deCentavos } from '../../utils/money';
import {
  clienteRepository,
  IClienteRepository,
  type ActualizarClienteRegistroInput,
  type CrearClienteRegistroInput,
} from '../../db/repositories/cliente.repository';
import { toClienteAdminDto, toClientesAdminDto, type ClienteAdminDto } from '../../dtos/cliente.dto';
import {
  esCorreoPlaceholder,
  normalizarCorreo,
  normalizarTelefono,
  normalizarTextoBusqueda,
  nombreCompletoCliente,
} from '../../utils/clientes';
import { SUCURSAL_POR_DEFECTO } from '../../config/sucursal';

export interface ActorClientes {
  idEmp: number;
  idSuc: number;
  nombre: string;
}

export interface FiltrosClientes {
  q?: string | null;
  estado?: 'todos' | 'activos' | 'inactivos' | null;
  deuda?: 'todas' | 'con-deuda' | 'sin-deuda' | null;
}

export interface IClientesService {
  listar(filtros?: FiltrosClientes): Promise<ClienteAdminDto[]>;
  obtener(idInput: string | number): Promise<ClienteAdminDto>;
  crear(actor: ActorClientes, body: Record<string, unknown>): Promise<ClienteAdminDto>;
  actualizar(idInput: string | number, body: Record<string, unknown>): Promise<ClienteAdminDto>;
  cambiarEstado(idInput: string | number, estado: boolean): Promise<ClienteAdminDto>;
}

const CORREO_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parsearIdCliente(idInput: string | number): number {
  const id = idValido(idInput);
  if (!id) throw errorFuncional('Identificador de cliente no válido', 400);
  return id;
}

function parsearTextoObligatorio(valor: unknown, nombreCampo: string, max = 100): string {
  const texto = typeof valor === 'string' ? valor.trim() : '';
  if (texto.length < 2) {
    throw errorFuncional(`${nombreCampo} es obligatorio (mínimo 2 caracteres)`, 400);
  }
  if (texto.length > max) {
    throw errorFuncional(`${nombreCampo} no puede exceder ${max} caracteres`, 400);
  }
  return texto;
}

function parsearTextoOpcional(valor: unknown, nombreCampo: string, max: number): string | null {
  const texto = typeof valor === 'string' ? valor.trim() : '';
  if (!texto) return null;
  if (texto.length > max) {
    throw errorFuncional(`${nombreCampo} no puede exceder ${max} caracteres`, 400);
  }
  return texto;
}

function parsearTelefono(valor: unknown): string {
  const telefono = normalizarTelefono(valor);
  if (!/^\d{10,15}$/.test(telefono)) {
    throw errorFuncional('El teléfono debe tener entre 10 y 15 dígitos', 400);
  }
  return telefono;
}

function parsearCorreo(valor: unknown): string | null {
  const correo = normalizarCorreo(valor);
  if (!correo) return null;
  if (esCorreoPlaceholder(correo) || !CORREO_REGEX.test(correo)) {
    throw errorFuncional('El correo electrónico no es válido', 400);
  }
  return correo;
}

function parsearMontoOpcional(valor: unknown, nombreCampo: string): number | null {
  if (valor === undefined || valor === null || valor === '') return null;
  const centavos = aCentavos(valor);
  if (centavos === null || centavos < 0) {
    throw errorFuncional(`${nombreCampo} debe ser un número mayor o igual a cero`, 400);
  }
  return deCentavos(centavos);
}

interface DatosClienteParseados {
  nombreCliente: string;
  apellidoPatCliente: string | null;
  apellidoMatCliente: string | null;
  telefono: string;
  correoCliente: string | null;
  limiteCredito: number | null;
  direccion: string | null;
  notas: string | null;
  deudaInicial?: number | null;
}

function parsearDatosCliente(body: Record<string, unknown>, incluirDeudaInicial: boolean): DatosClienteParseados {
  const datos: DatosClienteParseados = {
    nombreCliente: parsearTextoObligatorio(body['nombreCliente'], 'El nombre', 100),
    apellidoPatCliente: parsearTextoOpcional(body['apellidoPatCliente'], 'El apellido paterno', 100),
    apellidoMatCliente: parsearTextoOpcional(body['apellidoMatCliente'], 'El apellido materno', 100),
    telefono: parsearTelefono(body['telefono']),
    correoCliente: parsearCorreo(body['correoCliente']),
    limiteCredito: parsearMontoOpcional(body['limiteCredito'], 'El límite de crédito'),
    direccion: parsearTextoOpcional(body['direccion'], 'La dirección', 255),
    notas: parsearTextoOpcional(body['notas'], 'Las notas', 500),
  };

  if (incluirDeudaInicial) {
    const deuda = parsearMontoOpcional(body['deudaInicial'], 'La deuda inicial');
    datos.deudaInicial = deuda !== null && deuda > 0 ? deuda : null;
  }

  return datos;
}

export class ClientesService implements IClientesService {
  constructor(private repo: IClienteRepository = clienteRepository) {}

  async listar(filtros: FiltrosClientes = {}): Promise<ClienteAdminDto[]> {
    const clientes = await this.repo.listarClientes();
    const termino = normalizarTextoBusqueda(filtros.q || '');
    const estado = filtros.estado || 'todos';
    const deuda = filtros.deuda || 'todas';

    const filtrados = clientes.filter((cliente) => {
      const activo = cliente.estadoCliente !== false;
      if (estado === 'activos' && !activo) return false;
      if (estado === 'inactivos' && activo) return false;

      const saldo = Number(cliente.saldoDeudor || 0);
      if (deuda === 'con-deuda' && saldo <= 0) return false;
      if (deuda === 'sin-deuda' && saldo > 0) return false;

      if (!termino) return true;
      const texto = normalizarTextoBusqueda(
        [
          nombreCompletoCliente(cliente),
          cliente.nombreCliente,
          cliente.apellidoPatCliente,
          cliente.apellidoMatCliente,
          cliente.telefono,
          normalizarTelefono(cliente.telefono),
          cliente.correoCliente,
          cliente.direccion,
          cliente.notas,
        ]
          .filter(Boolean)
          .join(' '),
      );
      return termino.split(' ').every((token) => texto.includes(token));
    });

    return toClientesAdminDto(filtrados);
  }

  async obtener(idInput: string | number): Promise<ClienteAdminDto> {
    const idCliente = parsearIdCliente(idInput);
    const cliente = await this.repo.obtenerClientePorId(idCliente);
    if (!cliente) throw errorFuncional('Cliente no encontrado', 404);
    const dto = toClienteAdminDto(cliente);
    if (!dto) throw errorFuncional('No fue posible normalizar el cliente', 500);
    return dto;
  }

  async crear(actor: ActorClientes, body: Record<string, unknown>): Promise<ClienteAdminDto> {
    const datos = parsearDatosCliente(body, true);
    const input: CrearClienteRegistroInput = {
      ...datos,
      idSuc: actor?.idSuc || SUCURSAL_POR_DEFECTO,
      idEmp: actor?.idEmp || 0,
      empleadoNombre: actor?.nombre || 'Administrador',
    };
    const cliente = await this.repo.crearCliente(input);
    const dto = toClienteAdminDto(cliente);
    if (!dto) throw errorFuncional('No fue posible normalizar el cliente', 500);
    return dto;
  }

  async actualizar(idInput: string | number, body: Record<string, unknown>): Promise<ClienteAdminDto> {
    const idCliente = parsearIdCliente(idInput);
    const datos = parsearDatosCliente(body, false);
    const input: ActualizarClienteRegistroInput = {
      nombreCliente: datos.nombreCliente,
      apellidoPatCliente: datos.apellidoPatCliente,
      apellidoMatCliente: datos.apellidoMatCliente,
      telefono: datos.telefono,
      correoCliente: datos.correoCliente,
      limiteCredito: datos.limiteCredito,
      direccion: datos.direccion,
      notas: datos.notas,
    };
    const actualizado = await this.repo.actualizarCliente(idCliente, input);
    if (!actualizado) throw errorFuncional('Cliente no encontrado', 404);
    const dto = toClienteAdminDto(actualizado);
    if (!dto) throw errorFuncional('No fue posible normalizar el cliente', 500);
    return dto;
  }

  async cambiarEstado(idInput: string | number, estado: boolean): Promise<ClienteAdminDto> {
    const idCliente = parsearIdCliente(idInput);
    if (typeof estado !== 'boolean') {
      throw errorFuncional('El estado del cliente es obligatorio', 400);
    }
    const actualizado = await this.repo.cambiarEstadoCliente(idCliente, estado);
    if (!actualizado) throw errorFuncional('Cliente no encontrado', 404);
    const dto = toClienteAdminDto(actualizado);
    if (!dto) throw errorFuncional('No fue posible normalizar el cliente', 500);
    return dto;
  }
}

export const clientesService = new ClientesService();
