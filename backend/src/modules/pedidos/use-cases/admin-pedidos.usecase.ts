import { errorFuncional, texto } from '../../../utils/formatters';
import { pedidoRepository, IPedidoRepository } from '../../../db/repositories/pedido.repository';
import { storageService, IStorageService } from '../../../services/storage.service';
import { FcmService, IFcmService } from '../../notificaciones/fcm.service';
import { defaultOrderStateMachine, OrderStateMachine } from '../pedido-state.machine';
import { folioPedido } from '../../../dtos/pedido.dto';
import { LiberarPedidosExpiradosUseCase } from './liberar-pedidos-expirados.usecase';
import { PedidoViewService, IPedidoViews, type PedidoAdminDto, type PedidoResumenAdminDto } from '../pedido.views';
import type { EstadoPedido, PedidoClienteEntity } from '../pedido.types';

export class AdminPedidosUseCase {
  constructor(
    private pedidoRepo: IPedidoRepository = pedidoRepository,
    private storage: IStorageService = storageService,
    private fcmService: IFcmService = new FcmService(),
    private stateMachine: OrderStateMachine = defaultOrderStateMachine,
    private liberar: LiberarPedidosExpiradosUseCase = new LiberarPedidosExpiradosUseCase(),
    private views: IPedidoViews = new PedidoViewService(),
  ) {}

  async listar(idSuc: number): Promise<PedidoResumenAdminDto[]> {
    const rows = await this.pedidoRepo.listPedidosAdmin(idSuc);
    return await this.views.listarAdmin(rows);
  }

  async obtener(idPedido: number, idSuc: number): Promise<PedidoAdminDto | null> {
    const pedidos = await this.pedidoRepo.listPedidosAdmin(idSuc);
    const pedido = pedidos.find((item) => item.idPedido === idPedido);
    if (!pedido) return null;
    return await this.views.admin(pedido);
  }

  private async buscarPedido(idPedido: number, idSuc: number): Promise<PedidoClienteEntity | null> {
    const pedidos = await this.pedidoRepo.listPedidosAdmin(idSuc);
    return pedidos.find((p) => p.idPedido === idPedido) || null;
  }

  async rechazar(idPedido: number, idSuc: number, idEmp: number, motivoInput: string): Promise<PedidoAdminDto | null> {
    const motivo = texto(motivoInput);
    if (!idPedido) throw errorFuncional('El pedido no es válido.', 400);
    if (motivo.length < 3 || motivo.length > 255) {
      throw errorFuncional('El motivo debe tener entre 3 y 255 caracteres.', 400);
    }

    const pedido = await this.buscarPedido(idPedido, idSuc);
    if (!pedido) throw errorFuncional('Pedido no encontrado.', 404);
    this.stateMachine.validarTransicion('RECHAZAR_PAGO', pedido.estado);

    const anteriorComprobante = pedido.comprobanteRuta || pedido.comprobanteUrl;
    const rechazado = await this.pedidoRepo.rechazarPedido(pedido.idCliente, idPedido, idEmp, motivo);

    if (anteriorComprobante) {
      await this.storage.eliminarArchivo(anteriorComprobante);
    }

    const folio = folioPedido(idPedido);
    void this.fcmService
      .enviarACliente(pedido.idCliente, {
        titulo: 'Comprobante Rechazado',
        cuerpo: `Tu comprobante del pedido #${folio} fue rechazado: ${motivo}. Por favor sube uno nuevo.`,
        data: { idPedido: String(idPedido), url: `/mis-pedidos/${idPedido}` },
      })
      .catch(() => undefined);

    const base: PedidoClienteEntity = rechazado || {
      ...pedido,
      estado: 'RECHAZADO',
      motivoRechazo: motivo,
      comprobanteRuta: null,
      comprobanteUrl: null,
    };
    return await this.views.admin(base);
  }

  async aprobar(idPedido: number, idSuc: number, idEmp: number): Promise<PedidoAdminDto | null> {
    if (!idPedido) throw errorFuncional('El pedido no es válido.', 400);

    const pedido = await this.buscarPedido(idPedido, idSuc);
    if (!pedido) throw errorFuncional('Pedido no encontrado.', 404);
    if (pedido.estado === 'PAGADO') throw errorFuncional('El pedido ya fue aprobado.', 409);
    this.stateMachine.validarTransicion('APROBAR_PAGO', pedido.estado);

    const aprobado = await this.pedidoRepo.aprobarPedido(pedido.idCliente, idPedido, idEmp);

    const folio = folioPedido(idPedido);
    void this.fcmService
      .enviarACliente(pedido.idCliente, {
        titulo: '¡Pago Aprobado!',
        cuerpo: `Tu comprobante del pedido #${folio} ha sido aprobado. Lo estamos preparando.`,
        data: { idPedido: String(idPedido), url: `/mis-pedidos/${idPedido}` },
      })
      .catch(() => undefined);

    const base: PedidoClienteEntity = aprobado || { ...pedido, estado: 'PAGADO' };
    return await this.views.admin(base);
  }

  async cambiarEstadoOperativo(
    idPedido: number,
    idSuc: number,
    _estadoActual: string,
    estadoNuevo: string,
  ): Promise<PedidoAdminDto | null> {
    if (!idPedido) throw errorFuncional('El pedido no es válido.', 400);

    const accion = estadoNuevo === 'LISTO' ? 'MARCAR_LISTO' : estadoNuevo === 'ENTREGADO' ? 'ENTREGAR' : null;
    if (!accion) {
      throw errorFuncional('El estado destino del pedido no es válido.', 400);
    }

    const pedido = await this.buscarPedido(idPedido, idSuc);
    if (!pedido) throw errorFuncional('Pedido no encontrado.', 404);
    const destino = this.stateMachine.validarTransicion(accion, pedido.estado) as EstadoPedido;

    const actualizado = await this.pedidoRepo.updateEstado(pedido.idCliente, idPedido, destino, pedido.estado);

    if (destino === 'LISTO') {
      const folio = folioPedido(idPedido);
      void this.fcmService
        .enviarACliente(pedido.idCliente, {
          titulo: '¡Tu Pedido está LISTO!',
          cuerpo: `Tu pedido #${folio} ya está listo para recoger en la tienda.`,
          data: { idPedido: String(idPedido), url: `/mis-pedidos/${idPedido}` },
        })
        .catch(() => undefined);
    }

    const base: PedidoClienteEntity = actualizado || { ...pedido, estado: destino };
    return await this.views.admin(base);
  }
}
