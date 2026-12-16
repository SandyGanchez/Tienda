import { errorFuncional } from '../../utils/formatters';
import { pedidoRepository, IPedidoRepository } from '../../db/repositories/pedido.repository';
import { productoRepository, IProductoRepository } from '../../db/repositories/producto.repository';
import {
  configuracionRepository,
  IConfiguracionRepository,
  type ConfiguracionTransferenciaEntity,
} from '../../db/repositories/configuracion.repository';
import { authRepository, IAuthRepository } from '../../db/repositories/auth.repository';
import { storageService, IStorageService, type IPresignedUploadService } from '../../services/storage.service';
import {
  folioPedido,
  normalizarConfiguracionTransferencia,
  normalizarDetallePedido,
  normalizarPedido,
  normalizarPedidoAdmin,
  configuracionTransferenciaPedido,
} from '../../dtos/pedido.dto';
import { OrderStateMachine, defaultOrderStateMachine } from './pedido-state.machine';
import { FcmService, IFcmService } from '../notificaciones/fcm.service';
import { SUCURSAL_POR_DEFECTO } from '../../config/sucursal';
import {
  PedidoViewService,
  IPedidoViews,
  type PedidoSeguroDto,
  type PedidoAdminDto,
  type PedidoResumenClienteDto,
  type PedidoResumenAdminDto,
} from './pedido.views';
import {
  LiberarPedidosExpiradosUseCase,
  type ResultadoLimpiezaPedidos,
} from './use-cases/liberar-pedidos-expirados.usecase';
import { CrearPedidoClienteUseCase } from './use-cases/crear-pedido.usecase';
import { CancelarPedidoUseCase } from './use-cases/cancelar-pedido.usecase';
import { ComprobantePedidoUseCase } from './use-cases/comprobante-pedido.usecase';
import { AdminPedidosUseCase } from './use-cases/admin-pedidos.usecase';

export {
  folioPedido,
  normalizarConfiguracionTransferencia,
  normalizarDetallePedido,
  normalizarPedido,
  normalizarPedidoAdmin,
  configuracionTransferenciaPedido,
};

export interface IClientePedidoService {
  obtenerSucursalDisponibleCliente(): Promise<number>;
  obtenerConfiguracionTransferencia(idSuc: number, exigirActiva?: boolean): Promise<ConfiguracionTransferenciaEntity>;
  crearPedidoCliente(idCliente: number, body: Record<string, unknown>): Promise<PedidoSeguroDto>;
  liberarPedidosExpirados(idCliente?: number | null, idSuc?: number): Promise<ResultadoLimpiezaPedidos | void>;
  listarPedidosCliente(idCliente: number): Promise<PedidoResumenClienteDto[]>;
  obtenerPedidoSeguro(idPedido: number, idCliente: number): Promise<PedidoSeguroDto | null>;
  cancelarPedidoCliente(idPedido: number, idCliente: number): Promise<PedidoSeguroDto>;
  presignComprobante(
    idPedido: number,
    idCliente: number,
    mimeType: string,
    contentLength: number,
    nombreOriginal?: string,
  ): Promise<Awaited<ReturnType<IPresignedUploadService['generarPresignedUpload']>>>;
  confirmarComprobante(
    idPedido: number,
    idCliente: number,
    keyOUrl: string,
    nombreOriginal?: string,
  ): Promise<PedidoSeguroDto>;
}

export interface IAdminPedidoService {
  listarPedidosAdmin(idSuc: number): Promise<PedidoResumenAdminDto[]>;
  obtenerPedidoAdmin(idPedido: number, idSuc: number): Promise<PedidoAdminDto | null>;
  rechazarPedidoAdmin(
    idPedido: number,
    idSuc: number,
    idEmp: number,
    motivoInput: string,
  ): Promise<PedidoAdminDto | null>;
  cancelarPedidoAdmin(
    idPedido: number,
    idSuc: number,
    idEmp: number,
    motivoInput?: string,
  ): Promise<PedidoAdminDto | null>;
  aprobarPedidoAdmin(idPedido: number, idSuc: number, idEmp: number): Promise<PedidoAdminDto | null>;
  cambiarEstadoOperativo(
    idPedido: number,
    idSuc: number,
    estadoActual: string,
    estadoNuevo: string,
  ): Promise<PedidoAdminDto | null>;
}

export interface IPedidosService extends IClientePedidoService, IAdminPedidoService {}

/**
 * Fachada delgada de pedidos. Orquesta casos de uso especializados con dependencias
 * explícitas; la máquina de estados y los mapeos son puros.
 */
export class PedidosService implements IPedidosService {
  private pedidoRepo: IPedidoRepository;
  private configRepo: IConfiguracionRepository;
  private views: IPedidoViews;
  private liberar: LiberarPedidosExpiradosUseCase;
  private crearPedido: CrearPedidoClienteUseCase;
  private cancelarPedido: CancelarPedidoUseCase;
  private comprobantePedido: ComprobantePedidoUseCase;
  private adminPedidos: AdminPedidosUseCase;

  constructor(
    stateMachine: OrderStateMachine = defaultOrderStateMachine,
    storage: IStorageService = storageService,
    pedidoRepo: IPedidoRepository = pedidoRepository,
    prodRepo: IProductoRepository = productoRepository,
    configRepo: IConfiguracionRepository = configuracionRepository,
    authRepo: IAuthRepository = authRepository,
    fcmService: IFcmService = new FcmService(),
  ) {
    this.pedidoRepo = pedidoRepo;
    this.configRepo = configRepo;
    this.views = new PedidoViewService(storage, configRepo, authRepo);
    this.liberar = new LiberarPedidosExpiradosUseCase(pedidoRepo, SUCURSAL_POR_DEFECTO);
    this.crearPedido = new CrearPedidoClienteUseCase(
      pedidoRepo,
      prodRepo,
      configRepo,
      authRepo,
      fcmService,
      this.liberar,
      this.views,
    );
    this.cancelarPedido = new CancelarPedidoUseCase(
      pedidoRepo,
      storage,
      fcmService,
      stateMachine,
      this.liberar,
      this.views,
    );
    this.comprobantePedido = new ComprobantePedidoUseCase(
      pedidoRepo,
      storage,
      fcmService,
      stateMachine,
      this.liberar,
      this.views,
    );
    this.adminPedidos = new AdminPedidosUseCase(
      pedidoRepo,
      storage,
      fcmService,
      stateMachine,
      this.liberar,
      this.views,
    );
  }

  async obtenerSucursalDisponibleCliente(): Promise<number> {
    return SUCURSAL_POR_DEFECTO;
  }

  async obtenerConfiguracionTransferencia(
    idSuc: number,
    exigirActiva = true,
  ): Promise<ConfiguracionTransferenciaEntity> {
    const conf = await this.configRepo.getConfiguracion(idSuc);
    if (!conf || (exigirActiva && !conf.activo)) {
      throw errorFuncional('Los pagos por transferencia no están disponibles en este momento.', 409);
    }
    return conf;
  }

  async liberarPedidosExpirados(idCliente?: number | null, idSuc: number = SUCURSAL_POR_DEFECTO) {
    void idCliente;
    return await this.liberar.ejecutar(idSuc);
  }

  async obtenerPedidoSeguro(idPedido: number, idCliente: number): Promise<PedidoSeguroDto | null> {
    const pedido = await this.pedidoRepo.getPedidoById(idCliente, idPedido);
    if (!pedido) return null;
    return await this.views.seguro(pedido);
  }

  async obtenerPedidoAdmin(idPedido: number, idSuc: number): Promise<PedidoAdminDto | null> {
    return await this.adminPedidos.obtener(idPedido, idSuc);
  }

  async crearPedidoCliente(idCliente: number, body: Record<string, unknown>): Promise<PedidoSeguroDto> {
    return await this.crearPedido.ejecutar(idCliente, body);
  }

  async cancelarPedidoCliente(idPedido: number, idCliente: number): Promise<PedidoSeguroDto> {
    return await this.cancelarPedido.cliente(idPedido, idCliente);
  }

  async cancelarPedidoAdmin(
    idPedido: number,
    idSuc: number,
    idEmp: number,
    motivoInput?: string,
  ): Promise<PedidoAdminDto | null> {
    return await this.cancelarPedido.admin(idPedido, idSuc, idEmp, motivoInput);
  }

  async presignComprobante(
    idPedido: number,
    idCliente: number,
    mimeType: string,
    contentLength: number,
    nombreOriginal?: string,
  ) {
    return await this.comprobantePedido.presign(idPedido, idCliente, mimeType, contentLength, nombreOriginal);
  }

  async confirmarComprobante(
    idPedido: number,
    idCliente: number,
    keyOUrl: string,
    nombreOriginal?: string,
  ): Promise<PedidoSeguroDto> {
    return await this.comprobantePedido.confirmar(idPedido, idCliente, keyOUrl, nombreOriginal);
  }

  async rechazarPedidoAdmin(
    idPedido: number,
    idSuc: number,
    idEmp: number,
    motivoInput: string,
  ): Promise<PedidoAdminDto | null> {
    return await this.adminPedidos.rechazar(idPedido, idSuc, idEmp, motivoInput);
  }

  async aprobarPedidoAdmin(idPedido: number, idSuc: number, idEmp: number): Promise<PedidoAdminDto | null> {
    return await this.adminPedidos.aprobar(idPedido, idSuc, idEmp);
  }

  async cambiarEstadoOperativo(
    idPedido: number,
    idSuc: number,
    estadoActual: string,
    estadoNuevo: string,
  ): Promise<PedidoAdminDto | null> {
    return await this.adminPedidos.cambiarEstadoOperativo(idPedido, idSuc, estadoActual, estadoNuevo);
  }

  async listarPedidosCliente(idCliente: number): Promise<PedidoResumenClienteDto[]> {
    const rows = await this.pedidoRepo.listPedidosCliente(idCliente);
    return this.views.listarCliente(rows);
  }

  async listarPedidosAdmin(idSuc: number): Promise<PedidoResumenAdminDto[]> {
    return await this.adminPedidos.listar(idSuc);
  }
}

export const pedidosService = new PedidosService();
