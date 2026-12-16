import { errorFuncional, idValido } from '../../utils/formatters';
import { fiadoRepository, IFiadoRepository } from '../../db/repositories/fiado.repository';
import { cajaRepository, ICajaRepository } from '../../db/repositories/caja.repository';
import {
  normalizarClienteDeudor,
  normalizarClientesDeudores,
  normalizarMovimientoCuenta,
  normalizarMovimientosCuenta,
  type ClienteDeudorDto,
  type MovimientoCuentaDto,
} from '../../dtos/fiado.dto';
import { aCentavos, deCentavos } from '../../utils/money';

export interface ActorFiados {
  idEmp: number;
  idSuc: number;
  nombre: string;
}

export interface CrearClienteRapidoInput {
  nombreCliente: string;
  apellidoPatCliente?: string;
  apellidoMatCliente?: string;
  telefono: string;
  correoCliente?: string;
  limiteCredito?: number | null;
  deudaInicial?: number | null;
  direccion?: string;
  notas?: string;
}

export interface ResumenFiados {
  totalDeuda: number;
  totalDeudores: number;
  deudaPromedio: number;
  topDeudores: ClienteDeudorDto[];
}

export interface IFiadosService {
  listarDeudores(idSuc: number): Promise<ClienteDeudorDto[]>;
  obtenerResumen(idSuc: number): Promise<ResumenFiados>;
  obtenerEstadoCuenta(
    idClienteInput: string | number,
  ): Promise<{ cliente: ClienteDeudorDto; movimientos: MovimientoCuentaDto[] }>;
  registrarAbono(
    empleado: ActorFiados,
    idClienteInput: string | number,
    data: {
      uuidAbono?: string | null;
      monto: number | string;
      metodoPago: string;
      concepto?: string | null;
    },
  ): Promise<{ abono: MovimientoCuentaDto; nuevoSaldo: number; mensaje: string }>;
  crearClienteRapido(empleado: ActorFiados, data: CrearClienteRapidoInput): Promise<ClienteDeudorDto>;
  registrarCargo(
    empleado: ActorFiados,
    idClienteInput: string | number,
    data: { monto: number | string; concepto: string },
  ): Promise<{ cargo: MovimientoCuentaDto; nuevoSaldo: number; mensaje: string }>;
}

export class FiadosService implements IFiadosService {
  constructor(
    private fiadoRepo: IFiadoRepository = fiadoRepository,
    private cajaRepo: ICajaRepository = cajaRepository,
  ) {}

  async listarDeudores(idSuc: number): Promise<ClienteDeudorDto[]> {
    const clientes = await this.fiadoRepo.listClientesDeudores(idSuc);
    return normalizarClientesDeudores(clientes);
  }

  async obtenerResumen(idSuc: number): Promise<ResumenFiados> {
    const clientes = await this.fiadoRepo.listClientesDeudores(idSuc);
    const deudoresConSaldo = clientes.filter((d) => (aCentavos(d.saldoDeudor ?? 0) ?? 0) > 0);

    let totalDeudaCentavos = 0;
    for (const d of deudoresConSaldo) {
      totalDeudaCentavos += aCentavos(d.saldoDeudor ?? 0) ?? 0;
    }

    const totalDeudores = deudoresConSaldo.length;
    const promedioCentavos = totalDeudores > 0 ? Math.round(totalDeudaCentavos / totalDeudores) : 0;

    const topDeudores = normalizarClientesDeudores(deudoresConSaldo.slice(0, 5));

    return {
      totalDeuda: deCentavos(totalDeudaCentavos),
      totalDeudores,
      deudaPromedio: deCentavos(promedioCentavos),
      topDeudores,
    };
  }

  async obtenerEstadoCuenta(
    idClienteInput: string | number,
  ): Promise<{ cliente: ClienteDeudorDto; movimientos: MovimientoCuentaDto[] }> {
    const idCliente = idValido(idClienteInput);
    if (!idCliente) {
      throw errorFuncional('Identificador de cliente no válido', 400);
    }

    const cliente = await this.fiadoRepo.getClienteById(idCliente);
    if (!cliente) {
      throw errorFuncional('Cliente no encontrado', 404);
    }

    const movimientos = await this.fiadoRepo.getHistorialCuenta(idCliente);
    const clienteNormalizado = normalizarClienteDeudor(cliente);
    if (!clienteNormalizado) throw errorFuncional('No fue posible normalizar el cliente', 500);

    return {
      cliente: clienteNormalizado,
      movimientos: normalizarMovimientosCuenta(movimientos),
    };
  }

  async registrarAbono(
    empleado: ActorFiados,
    idClienteInput: string | number,
    data: {
      uuidAbono?: string | null;
      monto: number | string;
      metodoPago: string;
      concepto?: string | null;
    },
  ): Promise<{ abono: MovimientoCuentaDto; nuevoSaldo: number; mensaje: string }> {
    const idCliente = idValido(idClienteInput);
    if (!idCliente) {
      throw errorFuncional('Identificador de cliente no válido', 400);
    }

    const montoCentavos = aCentavos(data.monto);
    if (montoCentavos === null || montoCentavos <= 0) {
      throw errorFuncional('El monto del abono debe ser mayor a cero', 400);
    }

    const cliente = await this.fiadoRepo.getClienteById(idCliente);
    if (!cliente) {
      throw errorFuncional('Cliente no encontrado', 404);
    }

    const metodoPagoValido = ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'].includes(data.metodoPago?.toUpperCase())
      ? (data.metodoPago.toUpperCase() as 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA')
      : 'EFECTIVO';

    const idSuc = empleado.idSuc;
    const sesionActiva = await this.cajaRepo.getSesionAbierta(idSuc, empleado.idEmp);

    const mov = await this.fiadoRepo.registrarAbono({
      uuidAbono: data.uuidAbono || null,
      idCliente,
      idSuc,
      idEmp: empleado.idEmp,
      empleadoNombre: empleado.nombre || 'Cajero',
      monto: deCentavos(montoCentavos),
      metodoPago: metodoPagoValido,
      concepto: data.concepto || null,
      idSesionCaja: sesionActiva?.idSesionCaja || null,
    });

    const monto = deCentavos(montoCentavos);
    const abono = normalizarMovimientoCuenta(mov);
    if (!abono) throw errorFuncional('No fue posible normalizar el abono', 500);
    return {
      abono,
      nuevoSaldo: mov.saldoNuevo,
      mensaje: `Abono de $${monto.toFixed(2)} registrado correctamente. Nuevo saldo: $${mov.saldoNuevo.toFixed(2)}`,
    };
  }

  async crearClienteRapido(empleado: ActorFiados, data: CrearClienteRapidoInput): Promise<ClienteDeudorDto> {
    const nuevo = await this.fiadoRepo.crearClienteRapido({
      ...data,
      idSuc: empleado.idSuc,
      idEmp: empleado.idEmp,
      empleadoNombre: empleado.nombre || 'Cajero',
    });
    const normalizado = normalizarClienteDeudor(nuevo);
    if (!normalizado) throw errorFuncional('No fue posible normalizar el cliente', 500);
    return normalizado;
  }

  async registrarCargo(
    empleado: ActorFiados,
    idClienteInput: string | number,
    data: { monto: number | string; concepto: string },
  ): Promise<{ cargo: MovimientoCuentaDto; nuevoSaldo: number; mensaje: string }> {
    const idCliente = idValido(idClienteInput);
    if (!idCliente) {
      throw errorFuncional('Identificador de cliente no válido', 400);
    }

    const montoCentavos = aCentavos(data.monto);
    if (montoCentavos === null || montoCentavos <= 0) {
      throw errorFuncional('El monto del cargo debe ser mayor a cero', 400);
    }

    const cliente = await this.fiadoRepo.getClienteById(idCliente);
    if (!cliente) {
      throw errorFuncional('Cliente no encontrado', 404);
    }

    const mov = await this.fiadoRepo.registrarCargo({
      idCliente,
      idSuc: empleado.idSuc,
      idEmp: empleado.idEmp,
      empleadoNombre: empleado.nombre || 'Personal',
      monto: deCentavos(montoCentavos),
      concepto: data.concepto || 'Cargo manual a cuenta',
    });

    const monto = deCentavos(montoCentavos);
    const cargo = normalizarMovimientoCuenta(mov);
    if (!cargo) throw errorFuncional('No fue posible normalizar el cargo', 500);
    return {
      cargo,
      nuevoSaldo: mov.saldoNuevo,
      mensaje: `Cargo de $${monto.toFixed(2)} registrado correctamente. Nuevo saldo: $${mov.saldoNuevo.toFixed(2)}`,
    };
  }
}

export const fiadosService = new FiadosService();
