import { errorFuncional, idValido, texto, uuidValido } from '../../../utils/formatters';
import { aCentavos, deCentavos, multiplicarCentavos } from '../../../utils/money';
import { SUCURSAL_POR_DEFECTO } from '../../../config/sucursal';
import { MAX_ITEMS_TRANSACCION } from '../../../db/base.repository';
import { pedidoRepository, IPedidoRepository } from '../../../db/repositories/pedido.repository';
import {
  productoRepository,
  IProductoRepository,
  type ProductoEntity,
} from '../../../db/repositories/producto.repository';
import { configuracionRepository, IConfiguracionRepository } from '../../../db/repositories/configuracion.repository';
import { authRepository, IAuthRepository } from '../../../db/repositories/auth.repository';
import { folioPedido } from '../../../dtos/pedido.dto';
import { FcmService, IFcmService } from '../../notificaciones/fcm.service';
import { LiberarPedidosExpiradosUseCase } from './liberar-pedidos-expirados.usecase';
import { PedidoViewService, IPedidoViews, type PedidoSeguroDto } from '../pedido.views';

function esRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

export class CrearPedidoClienteUseCase {
  constructor(
    private pedidoRepo: IPedidoRepository = pedidoRepository,
    private prodRepo: IProductoRepository = productoRepository,
    private configRepo: IConfiguracionRepository = configuracionRepository,
    private authRepo: IAuthRepository = authRepository,
    private fcmService: IFcmService = new FcmService(),
    private liberar: LiberarPedidosExpiradosUseCase = new LiberarPedidosExpiradosUseCase(),
    private views: IPedidoViews = new PedidoViewService(),
  ) {}

  async ejecutar(idCliente: number, body: Record<string, unknown>): Promise<PedidoSeguroDto> {
    const uuid = uuidValido(body.uuidPedido);
    if (!uuid) throw errorFuncional('uuidPedido no es válido', 400);

    const idSuc = SUCURSAL_POR_DEFECTO;
    await this.liberar.ejecutar(idSuc);

    // Idempotencia rápida: si el pedido ya fue creado previamente, retornarlo sin duplicar
    const existente = await this.pedidoRepo.getPedidoByUuid(uuid, idCliente);
    if (existente) {
      return await this.views.seguro(existente);
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      throw errorFuncional('El pedido debe incluir al menos un producto.', 400);
    }
    const rawItems = body.items;
    if (rawItems.length > MAX_ITEMS_TRANSACCION) {
      throw errorFuncional(`El pedido no puede contener más de ${MAX_ITEMS_TRANSACCION} ítems por solicitud.`, 400);
    }

    const cantidades = new Map<number, number>();
    for (let index = 0; index < rawItems.length; index++) {
      const item = esRegistro(rawItems[index]) ? rawItems[index] : {};
      const rawId = item.idPro ?? item.id ?? item.productoId;
      const idPro = idValido(rawId);
      const cantidad = Number(item.cantidad);
      if (!idPro) {
        throw errorFuncional('El identificador del producto es requerido', 400, {
          errores: [{ campo: `items.${index}.idPro`, mensaje: 'El identificador del producto es requerido' }],
        });
      }
      if (!Number.isInteger(cantidad) || cantidad <= 0) {
        throw errorFuncional('Cada producto debe tener una cantidad entera mayor que cero.', 400, {
          errores: [{ campo: `items.${index}.cantidad`, mensaje: 'La cantidad debe ser mayor que cero' }],
        });
      }
      cantidades.set(idPro, (cantidades.get(idPro) || 0) + cantidad);
    }

    const maxProductos = MAX_ITEMS_TRANSACCION - 2;
    if (cantidades.size > maxProductos) {
      throw errorFuncional(
        `El pedido no puede contener más de ${maxProductos} productos distintos por transacción.`,
        400,
      );
    }

    const configuracion = await this.configRepo.getConfiguracion(idSuc);
    if (!configuracion || !configuracion.activo) {
      throw errorFuncional('Los pagos por transferencia no están disponibles en este momento.', 409);
    }

    const idsProductos = [...cantidades.keys()];
    const productos = await this.prodRepo.getProductosByIds(idsProductos, idSuc);
    const productosMap = new Map<number, ProductoEntity>(productos.map((p) => [p.idPro, p]));

    const itemsPedido = [];
    let totalCentavos = 0;
    for (const [idPro, cantidad] of cantidades.entries()) {
      const prod = productosMap.get(idPro);
      if (!prod) {
        throw errorFuncional('Uno de los productos ya no está disponible.', 404, { idPro });
      }
      if (!prod.activoPro) {
        throw errorFuncional(`${prod.nombrePro} ya no está disponible para venta.`, 409, { idPro });
      }
      if (cantidad > prod.existenciaPro) {
        throw errorFuncional(`Stock insuficiente para ${prod.nombrePro}.`, 409, {
          idPro,
          disponible: prod.existenciaPro,
        });
      }
      const precioCentavos = aCentavos(prod.precioVentaPro);
      if (precioCentavos === null || precioCentavos < 0) {
        throw errorFuncional(`${prod.nombrePro} no tiene un precio válido.`, 409, { idPro });
      }
      const subtotalCentavos = multiplicarCentavos(precioCentavos, cantidad);
      totalCentavos += subtotalCentavos;
      itemsPedido.push({
        idPro,
        nombrePro: prod.nombrePro,
        cantidad,
        precioUnitario: deCentavos(precioCentavos),
        imagenPro: prod.imagenPro || undefined,
      });
    }

    const cliente = await this.authRepo.findClienteById(idCliente);
    const nombreCompleto = cliente
      ? [cliente.nombreCliente, cliente.apellidoPatCliente, cliente.apellidoMatCliente].filter(Boolean).join(' ')
      : undefined;

    const ahora = new Date();
    const fechaLimitePago = new Date(ahora.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const pedido = await this.pedidoRepo.createPedido({
      uuidPedido: uuid,
      idCliente,
      idSuc,
      clienteNombre: nombreCompleto || cliente?.nombreCliente,
      clienteCorreo: cliente?.correoCliente,
      clienteTelefono: cliente?.telefono || undefined,
      totalPedido: deCentavos(totalCentavos),
      fechaLimitePago,
      items: itemsPedido,
    });

    const folio = folioPedido(pedido.idPedido);
    void this.fcmService
      .enviarACliente(idCliente, {
        titulo: 'Pedido Registrado',
        cuerpo: `Tu pedido #${folio} ha sido registrado exitosamente. Recuerda subir tu comprobante antes de vencer.`,
        data: { idPedido: String(pedido.idPedido), url: `/mis-pedidos/${pedido.idPedido}` },
      })
      .catch(() => undefined);
    void this.fcmService
      .enviarAEmpleados({
        titulo: 'Nuevo Pedido en Línea',
        cuerpo: `Se registró el pedido #${folio} por un total de $${pedido.totalPedido}.`,
        data: { idPedido: String(pedido.idPedido), url: `/pedidos-online/${pedido.idPedido}` },
      })
      .catch(() => undefined);

    return await this.views.seguro(pedido);
  }
}
