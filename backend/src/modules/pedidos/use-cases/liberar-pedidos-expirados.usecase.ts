import { pedidoRepository, IPedidoRepository } from '../../../db/repositories/pedido.repository';
import { SUCURSAL_POR_DEFECTO } from '../../../config/sucursal';
import { logError } from '../../../utils/logger';

export interface ResultadoLimpiezaPedidos {
  candidatos: number;
  expirados: number;
  errores: number;
}

const LIMITE_POR_DEFECTO = 25;

/**
 * Limpieza local, acotada e idempotente de pedidos vencidos.
 * No depende de EventBridge: consulta candidatos por estado/fecha y confirma cada
 * expiración con condición atómica en DynamoDB (evita doble devolución de stock).
 */
export class LiberarPedidosExpiradosUseCase {
  constructor(
    private pedidoRepo: IPedidoRepository = pedidoRepository,
    private idSucursal: number = SUCURSAL_POR_DEFECTO,
  ) {}

  async ejecutar(
    idSuc: number = this.idSucursal,
    limite: number = LIMITE_POR_DEFECTO,
  ): Promise<ResultadoLimpiezaPedidos> {
    const limiteSeguro = Math.max(1, Math.min(limite, 100));
    const ahoraIso = new Date().toISOString();
    const resultado: ResultadoLimpiezaPedidos = { candidatos: 0, expirados: 0, errores: 0 };

    try {
      const candidatos = await this.pedidoRepo.listPedidosExpirados(idSuc, ahoraIso, limiteSeguro);
      resultado.candidatos = candidatos.length;

      for (const candidato of candidatos) {
        try {
          const actualizado = await this.pedidoRepo.expirarPedido(candidato.idCliente, candidato.idPedido);
          if (actualizado?.estado === 'EXPIRADO') {
            resultado.expirados += 1;
          }
        } catch (err) {
          resultado.errores += 1;
          logError('pedido_expiracion_automatica_error', { idPedido: candidato.idPedido, error: err });
        }
      }
    } catch (err) {
      resultado.errores += 1;
      logError('pedidos_expirados_limpieza_error', { error: err });
    }

    return resultado;
  }
}
