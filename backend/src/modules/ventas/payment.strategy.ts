import { errorFuncional } from '../../errors/app-error';
import { aCentavos, deCentavos } from '../../utils/money';

export type PagoEntrada = Record<string, unknown>;

export interface PaymentResult {
  readonly metodoPago: string;
  readonly pagoCon: number;
  readonly cambio: number;
  readonly montoRecibidoDb: number | null;
}

/**
 * =========================================================================
 * Interface Segregation Principle (ISP) - Pagos
 * =========================================================================
 * Segregación de responsabilidades:
 * - IPaymentInputValidator: Validadores de carga útil previos a verificación de caja/stock
 * - IPaymentCalculator: Motores de cálculo financiero
 */
export interface IPaymentInputValidator {
  validarEntrada(body: PagoEntrada): void;
}

export interface IPaymentCalculator {
  validarYCalcular(totalVenta: number, body: PagoEntrada): PaymentResult;
}

export interface IPaymentStrategy extends IPaymentInputValidator, IPaymentCalculator {
  readonly metodo: string;
}

/**
 * BasePaymentStrategy: Supertipo abstracto para todas las estrategias de pago.
 * Implementa el Principio de Sustitución de Liskov (LSP) y Segregación de Interfaces (ISP):
 * - Garantiza que las precondiciones no se endurezcan arbitrariamente en los subtipos.
 * - Garantiza que las postcondiciones e invariantes financieros se validen en centavos.
 */
export abstract class BasePaymentStrategy implements IPaymentStrategy {
  abstract readonly metodo: string;

  validarEntrada(_body: PagoEntrada): void {
    // Por defecto no requiere campos adicionales obligatorios.
  }

  validarYCalcular(totalVenta: number, body: PagoEntrada): PaymentResult {
    const totalCentavos = aCentavos(totalVenta);
    if (totalCentavos === null || totalCentavos < 0) {
      throw errorFuncional('El total de la venta no es válido', 400);
    }

    const resultado = this.calcularPago(deCentavos(totalCentavos), body);
    this.verificarInvariantes(totalCentavos, resultado);
    return resultado;
  }

  protected abstract calcularPago(totalVenta: number, body: PagoEntrada): PaymentResult;

  protected verificarInvariantes(totalCentavos: number, resultado: PaymentResult): void {
    if (resultado.metodoPago !== this.metodo) {
      throw errorFuncional('Inconsistencia en el método de pago devuelto', 500);
    }
    const pagoConCentavos = aCentavos(resultado.pagoCon);
    const cambioCentavos = aCentavos(resultado.cambio);
    if (pagoConCentavos === null || cambioCentavos === null) {
      throw errorFuncional('Inconsistencia en el cálculo matemático del pago', 500);
    }
    if (pagoConCentavos < totalCentavos) {
      throw errorFuncional('El monto recibido es menor al total de la venta', 400);
    }
    if (cambioCentavos < 0) {
      throw errorFuncional('El efectivo recibido es insuficiente.', 400);
    }
    if (pagoConCentavos - cambioCentavos !== totalCentavos) {
      throw errorFuncional('Inconsistencia en el cálculo matemático del pago', 500);
    }
  }
}

/**
 * Estrategia de pago para EFECTIVO:
 * Valida que el monto recibido sea válido y mayor o igual al total,
 * calculando el cambio correspondiente.
 */
export class EfectivoPaymentStrategy extends BasePaymentStrategy {
  readonly metodo = 'EFECTIVO';

  override validarEntrada(body: PagoEntrada): void {
    const montoRecibidoCentavos = aCentavos(body?.montoRecibido);
    if (montoRecibidoCentavos === null || montoRecibidoCentavos < 0) {
      throw errorFuncional('El monto recibido no es válido', 400);
    }
  }

  protected override calcularPago(totalVenta: number, body: PagoEntrada): PaymentResult {
    this.validarEntrada(body);

    const totalCentavos = aCentavos(totalVenta);
    if (totalCentavos === null || totalCentavos < 0) {
      throw errorFuncional('El total de la venta no es válido', 400);
    }

    const montoRecibidoCentavos = aCentavos(body?.montoRecibido);
    if (montoRecibidoCentavos === null) {
      throw errorFuncional('El monto recibido no es válido', 400);
    }
    const cambioCentavos = montoRecibidoCentavos - totalCentavos;
    if (cambioCentavos < 0) {
      throw errorFuncional('El efectivo recibido es insuficiente.', 400);
    }

    const pagoCon = deCentavos(montoRecibidoCentavos);
    const cambio = deCentavos(cambioCentavos);

    return {
      metodoPago: this.metodo,
      pagoCon,
      cambio,
      montoRecibidoDb: pagoCon,
    };
  }
}

/**
 * Estrategia de pago para TARJETA:
 * El pago se realiza por el monto exacto, sin cambio.
 */
export class TarjetaPaymentStrategy extends BasePaymentStrategy {
  readonly metodo = 'TARJETA';

  protected override calcularPago(totalVenta: number, _body: PagoEntrada): PaymentResult {
    const totalCentavos = aCentavos(totalVenta) ?? 0;
    return {
      metodoPago: this.metodo,
      pagoCon: deCentavos(totalCentavos),
      cambio: 0,
      montoRecibidoDb: null,
    };
  }
}

/**
 * Estrategia de pago para TRANSFERENCIA:
 * El pago se liquida por el monto exacto, sin cambio.
 */
export class TransferenciaPaymentStrategy extends BasePaymentStrategy {
  readonly metodo = 'TRANSFERENCIA';

  protected override calcularPago(totalVenta: number, _body: PagoEntrada): PaymentResult {
    const totalCentavos = aCentavos(totalVenta) ?? 0;
    return {
      metodoPago: this.metodo,
      pagoCon: deCentavos(totalCentavos),
      cambio: 0,
      montoRecibidoDb: null,
    };
  }
}

/**
 * Estrategia de pago para FIADO / CRÉDITO:
 * Requiere que se indique el idCliente. El pago se registra por el monto total sin cambio.
 */
export class FiadoPaymentStrategy extends BasePaymentStrategy {
  readonly metodo = 'FIADO';

  override validarEntrada(body: PagoEntrada): void {
    if (!body?.idCliente) {
      throw errorFuncional('Para ventas a crédito (FIADO) es obligatorio seleccionar un cliente', 400);
    }
  }

  protected override calcularPago(totalVenta: number, _body: PagoEntrada): PaymentResult {
    const totalCentavos = aCentavos(totalVenta) ?? 0;
    return {
      metodoPago: this.metodo,
      pagoCon: deCentavos(totalCentavos),
      cambio: 0,
      montoRecibidoDb: null,
    };
  }
}

/**
 * Registro de estrategias de pago: Cumple OCP y LSP permitiendo registrar nuevos métodos
 * de pago que heredan de BasePaymentStrategy garantizando total sustituibilidad.
 */
export class PaymentStrategyRegistry {
  private strategies = new Map<string, IPaymentStrategy>();

  constructor() {
    this.register(new EfectivoPaymentStrategy());
    this.register(new TarjetaPaymentStrategy());
    this.register(new TransferenciaPaymentStrategy());
    this.register(new FiadoPaymentStrategy());
  }

  register(strategy: IPaymentStrategy): this {
    this.strategies.set(strategy.metodo.toUpperCase(), strategy);
    return this;
  }

  get(metodo: string): IPaymentStrategy {
    const normalizado = String(metodo || '')
      .trim()
      .toUpperCase();
    const strategy = this.strategies.get(normalizado);
    if (!strategy) {
      throw errorFuncional('El método de pago no es válido', 400);
    }
    return strategy;
  }

  has(metodo: string): boolean {
    const normalizado = String(metodo || '')
      .trim()
      .toUpperCase();
    return this.strategies.has(normalizado);
  }

  metodosDisponibles(): string[] {
    return [...this.strategies.keys()];
  }
}

export const defaultPaymentRegistry = new PaymentStrategyRegistry();
