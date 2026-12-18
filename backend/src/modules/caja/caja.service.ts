import { errorFuncional, idValido, encodeId, texto, uuidValido } from '../../utils/formatters';
import { aCentavos, deCentavos } from '../../utils/money';
import { cajaRepository, ICajaRepository, type MovimientoCajaEntity } from '../../db/repositories/caja.repository';
import { ventaRepository, IVentaRepository } from '../../db/repositories/venta.repository';
import { normalizarCaja, type CajaDto, type CajaDtoInput } from '../../dtos/caja.dto';
import { idSucursalSesion } from '../../config/sucursal';
import { ROL_CAJERO, type Rol } from '../../shared/roles';

export { normalizarCaja };
export type { CajaDto };

export type CajaResumenInput = CajaDtoInput;

export interface ActorCaja {
  idEmp: number;
  idSuc: number;
  cargo: Rol | null;
}

/**
 * =========================================================================
 * Dependency Inversion Principle (DIP) - Caja
 * =========================================================================
 * Abstracción ICajaService para desacoplar CajaController y permitir
 * inyección de dependencias de repositorios.
 */
export interface ICajaService {
  obtenerCajaActual(idEmp: number, idSuc: number): Promise<CajaDto | null>;
  calcularResumenCaja(caja: CajaResumenInput): Promise<CajaDto>;
  abrirCaja(
    idEmp: number,
    idSuc: number,
    uuidInput: string,
    fondoInicialInput: number | string,
    empleadoNombre?: string,
  ): Promise<CajaDto>;
  registrarMovimiento(
    idEmp: number,
    idSuc: number,
    uuidInput: string,
    tipoMovimiento: string,
    conceptoInput: string,
    montoInput: number | string,
  ): Promise<MovimientoCajaEntity>;
  listarMovimientos(idEmp: number, idSuc: number): Promise<MovimientoCajaEntity[]>;
  cerrarCaja(
    idEmp: number,
    idSuc: number,
    efectivoContadoInput: number | string,
    observacionesInput?: string,
  ): Promise<CajaDto>;
  historial(empleado: ActorCaja, query: Record<string, unknown>): Promise<CajaDto[]>;
  detalle(idSesionCaja: number, empleado: ActorCaja): Promise<CajaDto | null>;
}

export class CajaService implements ICajaService {
  constructor(
    private cajaRepo: ICajaRepository = cajaRepository,
    private ventaRepo: IVentaRepository = ventaRepository,
  ) {}

  async obtenerCajaActual(idEmp: number, idSuc: number): Promise<CajaDto | null> {
    const abierta = await this.cajaRepo.getSesionAbierta(idSuc, idEmp);
    return normalizarCaja(abierta);
  }

  async calcularResumenCaja(caja: CajaResumenInput): Promise<CajaDto> {
    const idSesionCaja = caja?.idSesionCaja ?? idValido(caja?.id);
    if (!idSesionCaja) {
      throw errorFuncional('Sesión de caja no válida', 400);
    }
    const idSuc = idSucursalSesion(caja.idSuc);

    const [ventas, movimientos] = await Promise.all([
      this.ventaRepo.listVentas(idSuc, { idSesionCaja }),
      this.cajaRepo.listMovimientos(idSesionCaja),
    ]);

    let totalVentas = 0;
    let totalEfectivo = 0;
    let totalTarjeta = 0;
    let totalTransferencia = 0;
    let totalFiado = 0;
    let numeroVentas = 0;
    for (const v of ventas) {
      if (v.estadoVenta === 'CANCELADA') continue;
      const tot = aCentavos(v.totalVenta) ?? 0;
      totalVentas += tot;
      numeroVentas += 1;
      const metodo = (v.metodoPago || 'EFECTIVO').toUpperCase();
      if (metodo === 'EFECTIVO') totalEfectivo += tot;
      else if (metodo === 'TARJETA') totalTarjeta += tot;
      else if (metodo === 'TRANSFERENCIA') totalTransferencia += tot;
      else if (metodo === 'FIADO') totalFiado += tot;
    }

    let totalIngresos = 0;
    let totalRetiros = 0;
    for (const m of movimientos) {
      const monto = aCentavos(m.monto) ?? 0;
      if (m.tipoMovimiento === 'INGRESO') totalIngresos += monto;
      else if (m.tipoMovimiento === 'RETIRO') totalRetiros += monto;
    }

    // Los acumuladores de la sesión son caché verificada: se comparan contra los
    // registros persistidos y las diferencias se reportan sin ocultarse con Math.max.
    const descuadres: Array<{ campo: string; persistido: number; acumulador: number }> = [];
    const comparar = (campo: string, persistidoCentavos: number, acumuladorValor: number | undefined | null) => {
      if (acumuladorValor === undefined || acumuladorValor === null) return;
      const acumuladorCentavos = aCentavos(acumuladorValor) ?? 0;
      if (persistidoCentavos !== acumuladorCentavos) {
        descuadres.push({
          campo,
          persistido: deCentavos(persistidoCentavos),
          acumulador: deCentavos(acumuladorCentavos),
        });
      }
    };
    comparar('totalVentas', totalVentas, caja.totalVentas);
    comparar('totalEfectivo', totalEfectivo, caja.totalEfectivo);
    comparar('totalTarjeta', totalTarjeta, caja.totalTarjeta);
    comparar('totalTransferencia', totalTransferencia, caja.totalTransferencia);
    comparar('totalFiado', totalFiado, caja.totalFiado);
    comparar('totalIngresos', totalIngresos, caja.totalIngresos);
    comparar('totalRetiros', totalRetiros, caja.totalRetiros);
    if (caja.numeroVentas !== undefined && caja.numeroVentas !== null && Number(caja.numeroVentas) !== numeroVentas) {
      descuadres.push({
        campo: 'numeroVentas',
        persistido: numeroVentas,
        acumulador: Number(caja.numeroVentas),
      });
    }

    const fondoInicialCentavos = aCentavos(caja.fondoInicial ?? 0) ?? 0;
    const efectivoEsperadoCentavos = fondoInicialCentavos + totalEfectivo + totalIngresos - totalRetiros;

    const base = normalizarCaja(caja) || {
      id: null,
      empleado: 'Cajero',
      nombreSuc: 'Doña paty',
    };
    return {
      ...base,
      totalVentas: deCentavos(totalVentas),
      totalEfectivo: deCentavos(totalEfectivo),
      totalTarjeta: deCentavos(totalTarjeta),
      totalTransferencia: deCentavos(totalTransferencia),
      totalFiado: deCentavos(totalFiado),
      numeroVentas,
      totalIngresos: deCentavos(totalIngresos),
      totalRetiros: deCentavos(totalRetiros),
      efectivoEsperado: deCentavos(efectivoEsperadoCentavos),
      descuadres,
    };
  }

  async abrirCaja(
    idEmp: number,
    idSuc: number,
    uuidInput: string,
    fondoInicialInput: number | string,
    empleadoNombre?: string,
  ): Promise<CajaDto> {
    const uuid = uuidValido(uuidInput);
    const fondo = aCentavos(fondoInicialInput);
    if (!uuid) throw errorFuncional('uuidSesionCaja no es válido', 400);
    if (fondo === null || fondo < 0) throw errorFuncional('El fondo inicial no es válido', 400);

    const existente = await this.cajaRepo.getSesionByUuid(uuid, idSuc);
    if (existente) {
      const normalizada = normalizarCaja(existente);
      if (!normalizada) throw errorFuncional('No fue posible construir la caja existente', 500);
      return normalizada;
    }

    const activa = await this.cajaRepo.getSesionAbierta(idSuc, idEmp);
    if (activa) {
      throw errorFuncional('Ya tienes una caja abierta.', 409);
    }
    const nueva = await this.cajaRepo.abrirSesion({
      idSuc,
      idEmp,
      fondoInicial: deCentavos(fondo),
      uuidSesionCaja: uuid,
      empleadoNombre,
    });
    const normalizada = normalizarCaja(nueva);
    if (!normalizada) throw errorFuncional('No fue posible construir la caja creada', 500);
    return normalizada;
  }

  async registrarMovimiento(
    idEmp: number,
    idSuc: number,
    uuidInput: string,
    tipoMovimiento: string,
    conceptoInput: string,
    montoInput: number | string,
  ): Promise<MovimientoCajaEntity> {
    const uuid = uuidValido(uuidInput);
    const tipo = texto(tipoMovimiento).toUpperCase();
    const concepto = texto(conceptoInput);
    const montoCentavos = aCentavos(montoInput);

    if (!uuid) throw errorFuncional('uuidMovimientoCaja no es válido', 400);
    if (!['INGRESO', 'RETIRO'].includes(tipo)) throw errorFuncional('El tipo de movimiento no es válido', 400);
    if (montoCentavos === null || montoCentavos <= 0) throw errorFuncional('El monto debe ser mayor que cero', 400);
    if (!concepto || concepto.length > 255) {
      throw errorFuncional('El concepto es obligatorio y admite hasta 255 caracteres', 400);
    }

    const existente = await this.cajaRepo.getMovimientoByUuid(uuid, idSuc);
    if (existente) {
      return { ...existente, monto: Number(existente.monto) };
    }

    const caja = await this.cajaRepo.getSesionAbierta(idSuc, idEmp);
    if (!caja) throw errorFuncional('No tienes una caja abierta.', 409);

    const movimiento = await this.cajaRepo.registrarMovimiento({
      idSuc: idSucursalSesion(caja.idSuc ?? idSuc),
      idEmp,
      idSesionCaja: caja.idSesionCaja,
      uuidMovimientoCaja: uuid,
      tipoMovimiento: tipo as 'INGRESO' | 'RETIRO',
      monto: deCentavos(montoCentavos),
      concepto,
    });

    return {
      ...movimiento,
      idSesionCaja: caja.idSesionCaja,
      idEmp,
      tipoMovimiento: tipo as 'INGRESO' | 'RETIRO',
      monto: Number(movimiento.monto),
      concepto,
    };
  }

  async listarMovimientos(idEmp: number, idSuc: number): Promise<MovimientoCajaEntity[]> {
    const caja = await this.cajaRepo.getSesionAbierta(idSuc, idEmp);
    if (!caja) throw errorFuncional('No tienes una caja abierta.', 404);

    const idSesionCaja = caja.idSesionCaja;
    if (!idSesionCaja) throw errorFuncional('Sesión de caja no válida', 400);

    const rows = await this.cajaRepo.listMovimientos(idSesionCaja);
    return rows.map((r) => ({ ...r, monto: Number(r.monto) }));
  }

  async cerrarCaja(
    idEmp: number,
    idSuc: number,
    efectivoContadoInput: number | string,
    observacionesInput?: string,
  ): Promise<CajaDto> {
    const contadoCentavos = aCentavos(efectivoContadoInput);
    const observaciones = texto(observacionesInput);
    if (contadoCentavos === null || contadoCentavos < 0) {
      throw errorFuncional('El efectivo contado no es válido', 400);
    }
    if (observaciones.length > 1000) throw errorFuncional('Las observaciones son demasiado largas', 400);

    const abierta = await this.cajaRepo.getSesionAbierta(idSuc, idEmp);
    if (!abierta) throw errorFuncional('No tienes una caja abierta.', 409);

    const resumen = await this.calcularResumenCaja(abierta);
    const esperadoCentavos = aCentavos(resumen.efectivoEsperado ?? 0) ?? 0;
    const diferenciaCentavos = contadoCentavos - esperadoCentavos;
    const diferencia = deCentavos(diferenciaCentavos);

    const cerrada = await this.cajaRepo.cerrarSesion(
      abierta.idSesionCaja,
      {
        montoReal: deCentavos(contadoCentavos),
        diferencia,
        observaciones: observaciones || undefined,
      },
      idSucursalSesion(abierta.idSuc ?? idSuc),
    );

    const base = normalizarCaja({ ...resumen, ...(cerrada || {}) }) || {
      id: encodeId(abierta.idSesionCaja),
      empleado: 'Cajero',
      nombreSuc: 'Doña paty',
    };
    return {
      ...base,
      efectivoContado: deCentavos(contadoCentavos),
      diferencia,
    };
  }

  async historial(empleado: ActorCaja, query: Record<string, unknown>): Promise<CajaDto[]> {
    let sesiones = await this.cajaRepo.listSesiones(empleado.idSuc);
    if (empleado.cargo === ROL_CAJERO) {
      sesiones = sesiones.filter((s) => s.idEmp === empleado.idEmp);
    }
    const estado = texto(query?.estado).toUpperCase();
    if (['ABIERTA', 'CERRADA'].includes(estado)) {
      sesiones = sesiones.filter((s) => s.estado === estado);
    }
    return sesiones.map((s) => normalizarCaja(s)).filter((c): c is CajaDto => c !== null);
  }

  async detalle(idSesionCaja: number, empleado: ActorCaja): Promise<CajaDto | null> {
    const caja = await this.cajaRepo.getSesionById(idSesionCaja, empleado.idSuc);
    if (!caja) return null;

    if (empleado.cargo === ROL_CAJERO && caja.idEmp !== empleado.idEmp) {
      return null;
    }

    const normalizada = normalizarCaja(caja);
    if (!normalizada) return null;
    const movimientos = await this.cajaRepo.listMovimientos(idSesionCaja);

    return {
      ...normalizada,
      movimientos: movimientos.map((m) => ({
        ...m,
        id: encodeId(m.idMovimientoCaja),
        monto: Number(m.monto),
      })),
    };
  }
}

export const cajaService = new CajaService();
