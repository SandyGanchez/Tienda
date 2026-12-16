import { errorFuncional } from '../../utils/formatters';
import type { EstadoPedido } from './pedido.types';

export type { EstadoPedido };

export interface TransitionRule {
  readonly accion: string;
  readonly origenesPermitidos: ReadonlySet<EstadoPedido>;
  readonly destino: EstadoPedido;
  readonly mensajeError?: (actual: string) => string;
}

/**
 * OrderStateMachine: Máquina de estados pura y extensible para pedidos.
 * Implementa el principio Open/Closed (OCP) permitiendo registrar nuevas transiciones
 * sin alterar la lógica de negocio de los casos de uso.
 */
export class OrderStateMachine {
  private transiciones = new Map<string, TransitionRule>();

  constructor() {
    this.registrarTransicion({
      accion: 'SUBIR_COMPROBANTE',
      origenesPermitidos: new Set<EstadoPedido>([
        'PENDIENTE_PAGO',
        'PENDIENTE',
        'EN_REVISION',
        'REVISION_COMPROBANTE',
        'RECHAZADO',
      ]),
      destino: 'EN_REVISION',
      mensajeError: (actual) => `No se puede adjuntar comprobante a un pedido en estado ${actual}.`,
    });

    this.registrarTransicion({
      accion: 'APROBAR_PAGO',
      origenesPermitidos: new Set<EstadoPedido>(['EN_REVISION', 'REVISION_COMPROBANTE']),
      destino: 'PAGADO',
      mensajeError: () => 'Sólo pueden aprobarse pedidos con pago en revisión.',
    });

    this.registrarTransicion({
      accion: 'RECHAZAR_PAGO',
      origenesPermitidos: new Set<EstadoPedido>(['EN_REVISION', 'REVISION_COMPROBANTE']),
      destino: 'RECHAZADO',
      mensajeError: () => 'Sólo pueden rechazarse pedidos con pago en revisión.',
    });

    this.registrarTransicion({
      accion: 'MARCAR_LISTO',
      origenesPermitidos: new Set<EstadoPedido>(['PAGADO']),
      destino: 'LISTO',
      mensajeError: (actual) => `El pedido debe estar en estado PAGADO para marcarse como LISTO (actual: ${actual}).`,
    });

    this.registrarTransicion({
      accion: 'ENTREGAR',
      origenesPermitidos: new Set<EstadoPedido>(['PAGADO', 'LISTO']),
      destino: 'ENTREGADO',
      mensajeError: (actual) => `El pedido debe estar en estado PAGADO para continuar (actual: ${actual}).`,
    });

    this.registrarTransicion({
      accion: 'CANCELAR',
      origenesPermitidos: new Set<EstadoPedido>([
        'PENDIENTE_PAGO',
        'PENDIENTE',
        'EN_REVISION',
        'REVISION_COMPROBANTE',
        'RECHAZADO',
        'PAGADO',
      ]),
      destino: 'CANCELADO',
      mensajeError: (actual) => `No se puede cancelar un pedido en estado ${actual}.`,
    });

    this.registrarTransicion({
      accion: 'EXPIRAR',
      origenesPermitidos: new Set<EstadoPedido>(['PENDIENTE_PAGO', 'PENDIENTE', 'RECHAZADO']),
      destino: 'EXPIRADO',
      mensajeError: (actual) => `Un pedido en estado ${actual} no puede expirar.`,
    });
  }

  registrarTransicion(regla: TransitionRule): this {
    this.transiciones.set(regla.accion.toUpperCase(), regla);
    return this;
  }

  validarTransicion(accion: string, estadoActual: string): EstadoPedido {
    const regla = this.transiciones.get(accion.toUpperCase());
    if (!regla) {
      throw errorFuncional(`Acción de transición desconocida: ${accion}`, 400);
    }

    const actualTipado = estadoActual as EstadoPedido;
    if (!regla.origenesPermitidos.has(actualTipado)) {
      const msg = regla.mensajeError
        ? regla.mensajeError(estadoActual)
        : `Transición no permitida desde ${estadoActual}.`;
      throw errorFuncional(msg, 409);
    }

    return regla.destino;
  }

  puedeTransicionar(accion: string, estadoActual: string): boolean {
    const regla = this.transiciones.get(accion.toUpperCase());
    if (!regla) return false;
    return regla.origenesPermitidos.has(estadoActual as EstadoPedido);
  }
}

export const defaultOrderStateMachine = new OrderStateMachine();
