import { encodeId } from '../../utils/formatters';
import { folioPedido, normalizarDetallePedido, type DetallePedidoDto } from '../../dtos/pedido.dto';
import { extensionesComprobante } from '../../config/s3';
import { storageService, IStorageService } from '../../services/storage.service';
import { configuracionRepository, IConfiguracionRepository } from '../../db/repositories/configuracion.repository';
import { authRepository, IAuthRepository } from '../../db/repositories/auth.repository';
import { idSucursalSesion, SUCURSAL_POR_DEFECTO } from '../../config/sucursal';
import type { PedidoClienteEntity } from './pedido.types';

export interface ConfiguracionTransferenciaView {
  banco: string;
  titular: string;
  clabe: string | null;
  numeroCuenta: string | null;
  instrucciones: string | null;
}

export interface ComprobanteView {
  nombre: string;
  mime: string;
  fecha: string;
  url: string;
}

export interface PedidoSeguroDto {
  id: string | null;
  folio: string;
  uuidPedido: string;
  fechaPedido: string;
  fechaLimitePago: string;
  estado: string;
  total: number;
  tieneComprobante: boolean;
  fechaComprobante: string;
  motivoRechazo: string | null;
  idVenta: string | null;
  fechaRevision: string | null;
  comprobanteUrl: string | null;
  comprobante: ComprobanteView | null;
  configuracionTransferencia: ConfiguracionTransferenciaView | null;
  items: DetallePedidoDto[];
}

export interface PedidoAdminDto extends PedidoSeguroDto {
  cliente: { id: string | null; nombre: string; correo: string; foto: string | null };
  empleadoRevisa: string | null;
}

export interface PedidoResumenClienteDto {
  id: string | null;
  folio: string;
  uuidPedido: string;
  fechaPedido: string;
  fechaLimitePago: string;
  estado: string;
  total: number;
  tieneComprobante: boolean;
  fechaComprobante: string | null;
  motivoRechazo: string | null;
  idVenta: string | null;
  fechaRevision: string | null;
}

export interface PedidoResumenAdminDto {
  id: string | null;
  folio: string;
  uuidPedido: string;
  fechaPedido: string;
  fechaLimitePago: string;
  estado: string;
  total: number;
  tieneComprobante: boolean;
  fechaComprobante: string | null;
  motivoRechazo: string | null;
  idVenta: string | null;
  fechaRevision: string | null;
  cliente: { id: string | null; nombre: string; correo: string; foto: string | null };
}

export interface IPedidoViews {
  seguro(pedido: PedidoClienteEntity): Promise<PedidoSeguroDto>;
  admin(pedido: PedidoClienteEntity): Promise<PedidoAdminDto>;
  listarCliente(rows: PedidoClienteEntity[]): PedidoResumenClienteDto[];
  listarAdmin(rows: PedidoClienteEntity[]): Promise<PedidoResumenAdminDto[]>;
}

export class PedidoViewService implements IPedidoViews {
  constructor(
    private storage: IStorageService = storageService,
    private configRepo: IConfiguracionRepository = configuracionRepository,
    private authRepo: IAuthRepository = authRepository,
  ) {}

  private async generarComprobanteUrl(pedido: PedidoClienteEntity): Promise<string | null> {
    const rutaComprobante = pedido.comprobanteRuta || pedido.comprobanteUrl;
    if (!rutaComprobante) return null;
    try {
      const key = this.storage.extraerKey(rutaComprobante);
      if (key && key.startsWith('comprobantes/')) {
        return await this.storage.generarPresignedDownload(
          key,
          pedido.comprobanteNombre || undefined,
          pedido.comprobanteMime || undefined,
        );
      }
    } catch (err) {
      console.error('Error al generar presigned download para comprobante:', err);
    }
    return null;
  }

  private async obtenerConfiguracion(idSuc: number): Promise<ConfiguracionTransferenciaView | null> {
    try {
      const conf = await this.configRepo.getConfiguracion(idSuc);
      if (!conf) return null;
      return {
        banco: conf.banco,
        titular: conf.titular,
        clabe: conf.clabe || null,
        numeroCuenta: conf.numeroCuenta || null,
        instrucciones: conf.instrucciones || null,
      };
    } catch (err) {
      console.error('Error al obtener configuracion de transferencia para pedido:', err);
      return null;
    }
  }

  private basePedido(pedido: PedidoClienteEntity) {
    const comprobante = pedido.comprobanteRuta || pedido.comprobanteUrl || null;
    return {
      id: encodeId(pedido.idPedido),
      folio: folioPedido(pedido.idPedido),
      uuidPedido: `pedido-${pedido.idPedido}`,
      fechaPedido: pedido.fechaCreacion,
      fechaLimitePago: pedido.fechaLimitePago || pedido.fechaCreacion,
      estado: pedido.estado,
      total: Number(pedido.totalPedido || 0),
      tieneComprobante: Boolean(comprobante),
      fechaComprobante: pedido.fechaComprobante || pedido.fechaCreacion,
      motivoRechazo: pedido.motivoRechazo || null,
      idVenta: pedido.idVenta ? encodeId(pedido.idVenta) : null,
      fechaRevision: pedido.fechaRevision || null,
    };
  }

  async seguro(pedido: PedidoClienteEntity): Promise<PedidoSeguroDto> {
    const comprobanteUrl = await this.generarComprobanteUrl(pedido);
    const configuracionTransferencia = await this.obtenerConfiguracion(idSucursalSesion(pedido.idSuc));
    const base = this.basePedido(pedido);
    return {
      ...base,
      comprobanteUrl,
      comprobante: comprobanteUrl
        ? {
            nombre: pedido.comprobanteNombre || 'comprobante',
            mime: pedido.comprobanteMime || 'image/jpeg',
            fecha: pedido.fechaComprobante || pedido.fechaCreacion,
            url: comprobanteUrl,
          }
        : null,
      configuracionTransferencia,
      items: (pedido.detalles || []).map(normalizarDetallePedido),
    };
  }

  async admin(pedido: PedidoClienteEntity): Promise<PedidoAdminDto> {
    const comprobanteUrl = await this.generarComprobanteUrl(pedido);
    const base = this.basePedido(pedido);
    const configuracionTransferencia = await this.obtenerConfiguracion(
      idSucursalSesion(pedido.idSuc ?? SUCURSAL_POR_DEFECTO),
    );

    let clienteData: { id: string | null; nombre: string; correo: string; foto: string | null } = {
      id: encodeId(pedido.idCliente),
      nombre: pedido.clienteNombre || 'Cliente',
      correo: pedido.clienteCorreo || '',
      foto: null,
    };
    try {
      const cli = await this.authRepo.findClienteById(pedido.idCliente);
      if (cli) {
        const nombreCompleto = [cli.nombreCliente, cli.apellidoPatCliente, cli.apellidoMatCliente]
          .filter(Boolean)
          .join(' ');
        clienteData = {
          id: encodeId(cli.idCliente),
          nombre: nombreCompleto || cli.nombreCliente || 'Cliente',
          correo: cli.correoCliente || '',
          foto: cli.fotoPerfil || null,
        };
      }
    } catch (err) {
      console.error('Error al obtener cliente para pedido admin:', err);
    }

    let empleadoRevisa: string | null = null;
    if (pedido.idEmpRevisa) {
      try {
        const emp = await this.authRepo.findEmpleadoById(pedido.idEmpRevisa);
        if (emp) {
          empleadoRevisa = [emp.nombreEmp, emp.apellidoPatEmp, emp.apellidoMatEmp].filter(Boolean).join(' ');
        }
      } catch (err) {
        console.error('Error al obtener empleado revisa para pedido admin:', err);
      }
    }

    return {
      ...base,
      cliente: clienteData,
      comprobanteUrl,
      comprobante: comprobanteUrl
        ? {
            nombre: pedido.comprobanteNombre || 'comprobante',
            mime: pedido.comprobanteMime || 'image/jpeg',
            fecha: pedido.fechaComprobante || pedido.fechaCreacion,
            url: comprobanteUrl,
          }
        : null,
      empleadoRevisa,
      configuracionTransferencia,
      items: (pedido.detalles || []).map(normalizarDetallePedido),
    };
  }

  listarCliente(rows: PedidoClienteEntity[]): PedidoResumenClienteDto[] {
    return rows.map((r) => {
      const base = this.basePedido(r);
      return {
        id: base.id,
        folio: base.folio,
        uuidPedido: base.uuidPedido,
        fechaPedido: base.fechaPedido,
        fechaLimitePago: base.fechaLimitePago,
        estado: base.estado,
        total: base.total,
        tieneComprobante: Boolean(r.comprobanteUrl),
        fechaComprobante: r.fechaCreacion,
        motivoRechazo: base.motivoRechazo,
        idVenta: base.idVenta,
        fechaRevision: base.fechaRevision,
      };
    });
  }

  async listarAdmin(rows: PedidoClienteEntity[]): Promise<PedidoResumenAdminDto[]> {
    const clienteIds = [...new Set<number>(rows.map((r) => Number(r.idCliente)).filter(Boolean))];
    const clientesMap = new Map<number, Awaited<ReturnType<IAuthRepository['findClienteById']>>>();
    await Promise.all(
      clienteIds.map(async (id) => {
        try {
          const c = await this.authRepo.findClienteById(id);
          if (c) clientesMap.set(id, c);
        } catch {
          // Lectura de perfil no crítica para listar pedidos
        }
      }),
    );

    return rows.map((r) => {
      const cli = clientesMap.get(r.idCliente);
      const nombreCli = cli
        ? [cli.nombreCliente, cli.apellidoPatCliente, cli.apellidoMatCliente].filter(Boolean).join(' ')
        : r.clienteNombre || 'Cliente';
      const correoCli = cli?.correoCliente || r.clienteCorreo || '';
      const fotoCli = cli?.fotoPerfil || null;
      const base = this.basePedido(r);

      return {
        id: base.id,
        folio: base.folio,
        uuidPedido: base.uuidPedido,
        fechaPedido: base.fechaPedido,
        fechaLimitePago: base.fechaLimitePago,
        estado: base.estado,
        total: base.total,
        tieneComprobante: Boolean(r.comprobanteUrl),
        fechaComprobante: r.fechaCreacion,
        motivoRechazo: null,
        idVenta: base.idVenta,
        fechaRevision: null,
        cliente: {
          id: encodeId(r.idCliente),
          nombre: nombreCli,
          correo: correoCli,
          foto: fotoCli,
        },
      };
    });
  }
}

export { extensionesComprobante };
