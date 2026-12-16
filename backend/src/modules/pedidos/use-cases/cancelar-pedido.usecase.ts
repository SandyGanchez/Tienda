import { errorFuncional, texto } from '../../../utils/formatters';
import { pedidoRepository, IPedidoRepository } from '../../../db/repositories/pedido.repository';
import { storageService, IStorageService } from '../../../services/storage.service';
import { FcmService, IFcmService } from '../../notificaciones/fcm.service';
import { defaultOrderStateMachine, OrderStateMachine } from '../pedido-state.machine';
import { folioPedido } from '../../../dtos/pedido.dto';
import { SUCURSAL_POR_DEFECTO } from '../../../config/sucursal';
import { LiberarPedidosExpiradosUseCase } from './liberar-pedidos-expirados.usecase';
import { PedidoViewService, IPedidoViews, type PedidoAdminDto, type PedidoSeguroDto } from '../pedido.views';
import type { PedidoClienteEntity } from '../pedido.types';

const ESTADOS_NO_CANCELABLES_CLIENTE = new Set(['PAGADO', 'LISTO', 'ENTREGADO', 'CANCELADO', 'EXPIRADO']);
const ESTADOS_NO_CANCELABLES_ADMIN = new Set(['PAGADO', 'LISTO', 'ENTREGADO', 'CANCELADO', 'EXPIRADO']);

export class CancelarPedidoUseCase {
  constructor(
    private pedidoRepo: IPedidoRepository = pedidoRepository,
    private storage: IStorageService = storageService,
    private fcmService: IFcmService = new FcmService(),
    private stateMachine: OrderStateMachine = defaultOrderStateMachine,
    private liberar: LiberarPedidosExpiradosUseCase = new LiberarPedidosExpiradosUseCase(),
    private views: IPedidoViews = new PedidoViewService(),
  ) {}

  async cliente(idPedido: number, idCliente: number): Promise<PedidoSeguroDto> {
    await this.liberar.ejecutar(SUCURSAL_POR_DEFECTO);
    const pedido = await this.pedidoRepo.getPedidoById(idCliente, idPedido);
    if (!pedido) throw errorFuncional('Pedido no encontrado.', 404);

    if (ESTADOS_NO_CANCELABLES_CLIENTE.has(pedido.estado)) {
      throw errorFuncional(`El pedido ya no puede cancelarse porque está en estado ${pedido.estado}.`, 409);
    }

    this.stateMachine.validarTransicion('CANCELAR', pedido.estado);

    const anteriorComprobante = pedido.comprobanteRuta || pedido.comprobanteUrl;
    const cancelado = await this.pedidoRepo.cancelarPedido(idCliente, idPedido, undefined, 'Cancelado por el cliente');

    if (anteriorComprobante) {
      await this.storage.eliminarArchivo(anteriorComprobante);
    }

    const folio = folioPedido(idPedido);
    void this.fcmService
      .enviarAEmpleados({
        titulo: 'Pedido Cancelado por Cliente',
        cuerpo: `El cliente canceló el pedido #${folio}. El inventario ha sido liberado.`,
        data: { idPedido: String(idPedido), url: `/pedidos-online/${idPedido}` },
      })
      .catch(() => undefined);

    const actualizado: PedidoClienteEntity = cancelado || {
      ...pedido,
      estado: 'CANCELADO',
      motivoCancelacion: 'Cancelado por el cliente',
    };
    return await this.views.seguro(actualizado);
  }

  async admin(idPedido: number, idSuc: number, idEmp: number, motivoInput?: string): Promise<PedidoAdminDto | null> {
    if (!idPedido) throw errorFuncional('El pedido no es válido.', 400);

    const motivo = motivoInput ? texto(motivoInput) : 'Cancelado por administración';
    if (motivoInput && (motivo.length < 3 || motivo.length > 255)) {
      throw errorFuncional('El motivo debe tener entre 3 y 255 caracteres.', 400);
    }

    await this.liberar.ejecutar(idSuc);
    const pedidos = await this.pedidoRepo.listPedidosAdmin(idSuc);
    const pedido = pedidos.find((p) => p.idPedido === idPedido);
    if (!pedido) throw errorFuncional('Pedido no encontrado.', 404);

    if (ESTADOS_NO_CANCELABLES_ADMIN.has(pedido.estado)) {
      throw errorFuncional(`No se puede cancelar el pedido en su estado actual (${pedido.estado}).`, 409);
    }

    this.stateMachine.validarTransicion('CANCELAR', pedido.estado);

    const anteriorComprobante = pedido.comprobanteRuta || pedido.comprobanteUrl;
    const cancelado = await this.pedidoRepo.cancelarPedido(pedido.idCliente, idPedido, idEmp, motivo);

    if (anteriorComprobante) {
      await this.storage.eliminarArchivo(anteriorComprobante);
    }

    const folio = folioPedido(idPedido);
    void this.fcmService
      .enviarACliente(pedido.idCliente, {
        titulo: 'Pedido Cancelado',
        cuerpo: `Tu pedido #${folio} fue cancelado por la tienda: ${motivo}.`,
        data: { idPedido: String(idPedido), url: `/mis-pedidos/${idPedido}` },
      })
      .catch(() => undefined);

    const actualizado: PedidoClienteEntity = cancelado || {
      ...pedido,
      estado: 'CANCELADO',
      motivoCancelacion: motivo,
    };
    return await this.views.admin(actualizado);
  }
}
