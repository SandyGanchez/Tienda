import { errorFuncional, idValido, texto, uuidValido } from '../../utils/formatters';
import { aCentavos, deCentavos, multiplicarCentavos, porcentajeMargen } from '../../utils/money';
import {
  toVentaRegistradaDto,
  toVentaListDto,
  toVentaDetalleDto,
  type VentaRegistradaDto,
  type VentaListDto,
  type VentaDetalleDto,
  type VentaDtoInput,
} from '../../dtos/venta.dto';
import { cajaRepository, ICajaRepository } from '../../db/repositories/caja.repository';
import {
  productoRepository,
  IProductoRepository,
  type ProductoEntity,
} from '../../db/repositories/producto.repository';
import {
  ventaRepository,
  IVentaRepository,
  type VentaEntity,
  type VentaCancelada,
} from '../../db/repositories/venta.repository';
import { PaymentStrategyRegistry, defaultPaymentRegistry, type PagoEntrada } from './payment.strategy';
import { MAX_ITEMS_TRANSACCION } from '../../db/base.repository';
import { ROL_CAJERO, type Rol } from '../../shared/roles';

export interface ActorVentas {
  idEmp: number;
  idSuc: number;
  cargo: Rol | null;
  nombre?: string;
  nombreEmp?: string;
  apellidoPatEmp?: string | null;
  apellidoMatEmp?: string | null;
}

export interface IVentasService {
  obtenerVentaRegistrada(idVenta: number, empleado: ActorVentas): Promise<VentaRegistradaDto | null>;
  crearVenta(empleado: ActorVentas, body: Record<string, unknown>): Promise<VentaRegistradaDto>;
  cancelarVenta(idVenta: number, idEmp: number, idSuc: number, motivo?: string): Promise<VentaCancelada>;
  listarVentas(empleado: ActorVentas): Promise<Array<VentaListDto | null>>;
  detalleVenta(idVenta: number, empleado: ActorVentas): Promise<VentaDetalleDto | null>;
}

const MAX_ITEMS_SOLICITUD_VENTA = 100;

function esRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function enriquecerVenta(v: VentaEntity): VentaDtoInput {
  const detalles = v.detalles || [];
  let costoTotalCentavos = aCentavos(v.costoTotal);
  if (costoTotalCentavos === null) {
    costoTotalCentavos = detalles.reduce((acumulado, d) => {
      const costoUnitario = aCentavos(d.costoUnitario ?? 0) ?? 0;
      return acumulado + multiplicarCentavos(costoUnitario, Number(d.cantidad || 0));
    }, 0);
  }
  const totalCentavos = aCentavos(v.totalVenta) ?? 0;
  const gananciaCentavos = aCentavos(v.ganancia) ?? totalCentavos - costoTotalCentavos;
  const margenPorcentaje =
    v.margenPorcentaje !== undefined ? Number(v.margenPorcentaje) : porcentajeMargen(gananciaCentavos, totalCentavos);
  return {
    ...v,
    costoTotal: deCentavos(costoTotalCentavos),
    ganancia: deCentavos(gananciaCentavos),
    margenPorcentaje,
  };
}

export class VentasService implements IVentasService {
  constructor(
    private paymentRegistry: PaymentStrategyRegistry = defaultPaymentRegistry,
    private cajaRepo: ICajaRepository = cajaRepository,
    private prodRepo: IProductoRepository = productoRepository,
    private ventaRepo: IVentaRepository = ventaRepository,
  ) {}

  async obtenerVentaRegistrada(idVenta: number, empleado: ActorVentas): Promise<VentaRegistradaDto | null> {
    const v = await this.ventaRepo.getVentaById(idVenta, empleado.idSuc);
    if (!v) return null;
    return toVentaRegistradaDto(v, empleado);
  }

  async crearVenta(empleado: ActorVentas, body: Record<string, unknown>): Promise<VentaRegistradaDto> {
    const uuidVenta = uuidValido(body.uuidVenta);
    if (!uuidVenta) throw errorFuncional('uuidVenta no es válido', 400);

    // Idempotencia rápida: si la venta ya fue registrada previamente, retornarla sin duplicar
    const existente = await this.ventaRepo.getVentaByUuid(uuidVenta, empleado.idSuc);
    if (existente) {
      const dtoExistente = toVentaRegistradaDto(existente, empleado);
      if (!dtoExistente) throw errorFuncional('No fue posible construir la venta existente', 500);
      return dtoExistente;
    }

    const metodoPago = texto(body.metodoPago).toUpperCase();
    const strategy = this.paymentRegistry.get(metodoPago);

    const montoNotaCentavos =
      body.montoNota === null || body.montoNota === undefined || body.montoNota === '' ? 0 : aCentavos(body.montoNota);
    if (montoNotaCentavos === null || montoNotaCentavos < 0) {
      throw errorFuncional('El monto de la nota no es válido', 400);
    }

    const rawItems: unknown[] = body.items === undefined ? [] : Array.isArray(body.items) ? body.items : [];
    if (body.items !== undefined && !Array.isArray(body.items)) {
      throw errorFuncional('Los productos o cantidades no son válidos', 400);
    }
    if (rawItems.length > MAX_ITEMS_SOLICITUD_VENTA) {
      throw errorFuncional(`La venta no puede contener más de ${MAX_ITEMS_SOLICITUD_VENTA} ítems por solicitud.`, 400);
    }

    const cantidades = new Map<number, number>();
    for (const rawItem of rawItems) {
      if (!esRegistro(rawItem)) {
        throw errorFuncional('Los productos o cantidades no son válidos', 400);
      }
      const idPro = idValido(rawItem.idPro ?? rawItem.id ?? rawItem.productoId);
      const cantidad = Number(rawItem.cantidad);
      if (!idPro || !Number.isInteger(cantidad) || cantidad <= 0) {
        throw errorFuncional('Los productos o cantidades no son válidos', 400);
      }
      cantidades.set(idPro, (cantidades.get(idPro) || 0) + cantidad);
    }

    if (cantidades.size === 0 && montoNotaCentavos <= 0) {
      throw errorFuncional('La venta debe contener al menos un producto o un importe adicional', 400);
    }

    let idCliente: number | null = null;
    if (body.idCliente !== undefined && body.idCliente !== null && body.idCliente !== '') {
      idCliente = idValido(body.idCliente);
      if (!idCliente) throw errorFuncional('El cliente de la venta no es válido', 400);
    }

    const bodyPago: PagoEntrada = { ...body, idCliente };
    strategy.validarEntrada(bodyPago);

    const itemsTransaccion = 3 + cantidades.size + (metodoPago === 'FIADO' ? 2 : 0);
    const maxProductos = MAX_ITEMS_TRANSACCION - (itemsTransaccion - cantidades.size);
    if (cantidades.size > maxProductos) {
      throw errorFuncional(
        `La venta excede el límite de ${MAX_ITEMS_TRANSACCION} ítems de la transacción (máximo ${maxProductos} productos distintos).`,
        400,
      );
    }

    const caja = await this.cajaRepo.getSesionAbierta(empleado.idSuc, empleado.idEmp);
    if (!caja) {
      throw errorFuncional('Debes abrir caja antes de registrar ventas.', 409);
    }

    const idsProductos = [...cantidades.keys()];
    const productos = await this.prodRepo.getProductosByIds(idsProductos, empleado.idSuc);
    const productosMap = new Map<number, ProductoEntity>(productos.map((p) => [p.idPro, p]));

    let totalCentavos = 0;
    let costoTotalCentavos = 0;
    const itemsParaVenta = [];
    for (const [idPro, cantidad] of cantidades.entries()) {
      const prod = productosMap.get(idPro);
      if (!prod) throw errorFuncional('El producto no existe', 404);
      if (prod.existenciaPro < cantidad) {
        throw errorFuncional(
          `Existencias insuficientes para "${prod.nombrePro}". Disponibles: ${prod.existenciaPro}`,
          409,
        );
      }
      const precioCentavos = aCentavos(prod.precioVentaPro);
      if (precioCentavos === null || precioCentavos < 0) {
        throw errorFuncional(`El producto "${prod.nombrePro}" no tiene un precio válido.`, 409, { idPro });
      }
      const costoCentavos = aCentavos(prod.costoPro ?? 0) ?? 0;
      const subtotalCentavos = multiplicarCentavos(precioCentavos, cantidad);
      const costoSubtotalCentavos = multiplicarCentavos(costoCentavos, cantidad);
      totalCentavos += subtotalCentavos;
      costoTotalCentavos += costoSubtotalCentavos;
      itemsParaVenta.push({
        idPro,
        nombrePro: prod.nombrePro,
        cantidad,
        precioUnitario: deCentavos(precioCentavos),
        costoUnitario: deCentavos(costoCentavos),
      });
    }

    if (montoNotaCentavos > 0) {
      totalCentavos += montoNotaCentavos;
    }

    const gananciaCentavos = totalCentavos - costoTotalCentavos;
    const margenPorcentaje = porcentajeMargen(gananciaCentavos, totalCentavos);
    const pagoResult = strategy.validarYCalcular(deCentavos(totalCentavos), bodyPago);

    const nota = texto(body.nota) || null;
    const forzar = Boolean(body.forzarVenta === true || body.permitirSobregiro === true);

    const venta = await this.ventaRepo.createVenta({
      uuidVenta,
      idSuc: empleado.idSuc,
      idEmp: empleado.idEmp,
      idSesionCaja: caja.idSesionCaja,
      idCliente,
      clienteNombre: texto(body.clienteNombre) || null,
      totalVenta: deCentavos(totalCentavos),
      costoTotal: deCentavos(costoTotalCentavos),
      ganancia: deCentavos(gananciaCentavos),
      margenPorcentaje,
      nota,
      montoNota: montoNotaCentavos > 0 ? deCentavos(montoNotaCentavos) : null,
      pagoCon: pagoResult.pagoCon,
      cambio: pagoResult.cambio,
      metodoPago,
      items: itemsParaVenta,
      forzarVenta: forzar,
    });

    const dto = toVentaRegistradaDto(venta, empleado);
    if (!dto) throw errorFuncional('No fue posible construir la venta registrada', 500);
    return dto;
  }

  async cancelarVenta(idVenta: number, idEmp: number, idSuc: number, motivoInput?: string): Promise<VentaCancelada> {
    const motivo = texto(motivoInput);
    if (!idVenta) throw errorFuncional('El folio de venta no es válido', 400);
    if (motivo.length < 3 || motivo.length > 255) {
      throw errorFuncional('El motivo debe tener entre 3 y 255 caracteres', 400);
    }

    return await this.ventaRepo.cancelarVenta(idVenta, idEmp, idSuc, motivo);
  }

  async listarVentas(empleado: ActorVentas): Promise<Array<VentaListDto | null>> {
    const ventas = await this.ventaRepo.listVentas(empleado.idSuc);

    const enriched = ventas.map(enriquecerVenta);

    if (empleado.cargo === ROL_CAJERO) {
      return enriched.filter((v) => v.idEmp === empleado.idEmp).map(toVentaListDto);
    }
    return enriched.map(toVentaListDto);
  }

  async detalleVenta(idVenta: number, empleado: ActorVentas): Promise<VentaDetalleDto | null> {
    const v = await this.ventaRepo.getVentaById(idVenta, empleado.idSuc);
    if (!v) return null;
    if (empleado.cargo === ROL_CAJERO && v.idEmp !== empleado.idEmp) {
      return null;
    }

    return toVentaDetalleDto(enriquecerVenta(v));
  }
}

export const ventasService = new VentasService();
