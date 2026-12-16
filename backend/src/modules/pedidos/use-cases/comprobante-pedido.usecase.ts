import { errorFuncional, texto } from '../../../utils/formatters';
import { extensionesComprobante, type PresignedUploadResult } from '../../../config/s3';
import { SUCURSAL_POR_DEFECTO } from '../../../config/sucursal';
import { pedidoRepository, IPedidoRepository } from '../../../db/repositories/pedido.repository';
import { storageService, IStorageService } from '../../../services/storage.service';
import { FcmService, IFcmService } from '../../notificaciones/fcm.service';
import { defaultOrderStateMachine, OrderStateMachine } from '../pedido-state.machine';
import { folioPedido } from '../../../dtos/pedido.dto';
import { LiberarPedidosExpiradosUseCase } from './liberar-pedidos-expirados.usecase';
import { PedidoViewService, IPedidoViews, type PedidoSeguroDto } from '../pedido.views';
import type { PedidoClienteEntity } from '../pedido.types';

function estaVencido(pedido: PedidoClienteEntity): boolean {
  if (pedido.estado === 'EXPIRADO') return true;
  if (!['PENDIENTE_PAGO', 'PENDIENTE', 'RECHAZADO'].includes(pedido.estado)) return false;
  if (!pedido.fechaLimitePago) return false;
  return new Date(pedido.fechaLimitePago).getTime() < Date.now();
}

export class ComprobantePedidoUseCase {
  constructor(
    private pedidoRepo: IPedidoRepository = pedidoRepository,
    private storage: IStorageService = storageService,
    private fcmService: IFcmService = new FcmService(),
    private stateMachine: OrderStateMachine = defaultOrderStateMachine,
    private liberar: LiberarPedidosExpiradosUseCase = new LiberarPedidosExpiradosUseCase(),
    private views: IPedidoViews = new PedidoViewService(),
  ) {}

  async presign(
    idPedido: number,
    idCliente: number,
    mimeType: string,
    contentLength: number,
    nombreOriginal?: string,
  ): Promise<PresignedUploadResult> {
    await this.liberar.ejecutar(SUCURSAL_POR_DEFECTO);
    const pedido = await this.pedidoRepo.getPedidoById(idCliente, idPedido);
    if (!pedido) throw errorFuncional('Pedido no encontrado.', 404);

    if (estaVencido(pedido)) {
      await this.pedidoRepo.expirarPedido(idCliente, idPedido);
      throw errorFuncional('Tu reserva expiró y los productos volvieron al inventario.', 409);
    }

    if (!this.stateMachine.puedeTransicionar('SUBIR_COMPROBANTE', pedido.estado)) {
      throw errorFuncional(`No se puede subir comprobante a un pedido en estado ${pedido.estado}.`, 409);
    }

    const mime = texto(mimeType).toLowerCase();
    if (!this.storage.esMimePermitidoComprobante(mime)) {
      throw errorFuncional('Solo se permiten imágenes JPEG, PNG, WEBP o documentos PDF.', 400);
    }

    return await this.storage.generarPresignedUpload({
      folder: 'comprobantes',
      mimeType: mime,
      contentLength: Number(contentLength),
      ownerSegments: [idCliente, idPedido],
      nombreArchivoOriginal: nombreOriginal || `comprobante-${idPedido}`,
    });
  }

  async confirmar(
    idPedido: number,
    idCliente: number,
    keyOUrl: string,
    nombreOriginal?: string,
  ): Promise<PedidoSeguroDto> {
    await this.liberar.ejecutar(SUCURSAL_POR_DEFECTO);
    const pedido = await this.pedidoRepo.getPedidoById(idCliente, idPedido);
    if (!pedido) throw errorFuncional('Pedido no encontrado.', 404);

    if (estaVencido(pedido)) {
      await this.pedidoRepo.expirarPedido(idCliente, idPedido);
      throw errorFuncional('Tu reserva expiró y los productos volvieron al inventario.', 409);
    }

    this.stateMachine.validarTransicion('SUBIR_COMPROBANTE', pedido.estado);

    const anteriorRuta = pedido.comprobanteRuta || pedido.comprobanteUrl;
    const key = this.storage.validarKeyEnPrefijo('comprobantes', [idCliente, idPedido], keyOUrl);
    const verificacion = await this.storage.verificarSubida(key, { mimePermitidos: extensionesComprobante });
    const mime = verificacion.mimeType;
    const baseFilename = key.split('/').pop() || 'comprobante';
    const nombreSeguro = this.storage.sanitizarNombre(nombreOriginal || baseFilename || 'comprobante');
    const fechaComprobante = new Date().toISOString();

    const actualizado = await this.pedidoRepo.updateComprobante(idCliente, idPedido, {
      comprobanteRuta: key,
      comprobanteUrl: key,
      comprobanteMime: mime,
      comprobanteNombre: nombreSeguro,
      fechaComprobante,
      estado: 'EN_REVISION',
    });

    if (anteriorRuta && anteriorRuta !== key) {
      await this.storage.eliminarArchivo(anteriorRuta);
    }

    const folio = folioPedido(idPedido);
    void this.fcmService
      .enviarAEmpleados({
        titulo: 'Comprobante de Pago Subido',
        cuerpo: `El cliente subió comprobante para el pedido #${folio}. Requiere validación.`,
        data: { idPedido: String(idPedido), url: `/pedidos-online/${idPedido}` },
      })
      .catch(() => undefined);

    const base: PedidoClienteEntity = actualizado || {
      ...pedido,
      estado: 'EN_REVISION',
      comprobanteRuta: key,
      comprobanteUrl: key,
      comprobanteMime: mime,
      comprobanteNombre: nombreSeguro,
      fechaComprobante,
    };
    return await this.views.seguro(base);
  }
}
