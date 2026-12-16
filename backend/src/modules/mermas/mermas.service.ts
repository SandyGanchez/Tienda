import { errorFuncional, idValido } from '../../utils/formatters';
import { mermaRepository, IMermaRepository } from '../../db/repositories/merma.repository';
import { productoRepository, IProductoRepository } from '../../db/repositories/producto.repository';
import { normalizarMerma, normalizarMermas, type MermaDto } from '../../dtos/merma.dto';
import { aCentavos, deCentavos, multiplicarCentavos } from '../../utils/money';

export interface ActorMermas {
  idEmp: number;
  idSuc: number;
  nombre: string;
}

export interface RegistrarMermaInput {
  uuidMerma?: string | null;
  idPro: string | number;
  cantidad: number | string;
  tipo: 'CADUCADO' | 'DANADO' | 'DEVOLUCION_PROVEEDOR' | 'CONSUMO_INTERNO' | 'OTRO';
  motivo: string;
  idProv?: string | number | null;
  estado?: 'APLICADO' | 'PENDIENTE_REPOSICION' | 'DEVUELTO_PROVEEDOR';
  forzarMerma?: boolean;
}

export interface MermaListQuery {
  tipo?: string;
  estado?: string;
  idProv?: string | number;
  fechaDesde?: string;
  fechaHasta?: string;
}

export interface IMermasService {
  registrarMerma(empleado: ActorMermas, data: RegistrarMermaInput): Promise<MermaDto>;
  listarMermas(idSuc: number, query: MermaListQuery): Promise<MermaDto[]>;
  obtenerResumen(idSuc: number, query?: { fechaDesde?: string; fechaHasta?: string }): Promise<Record<string, unknown>>;
  actualizarEstado(
    idMermaInput: string | number,
    estado: 'APLICADO' | 'PENDIENTE_REPOSICION' | 'DEVUELTO_PROVEEDOR',
    idSuc: number,
  ): Promise<MermaDto>;
  obtenerPorId(idMermaInput: string | number, idSuc: number): Promise<MermaDto>;
}

export class MermasService implements IMermasService {
  constructor(
    private mermaRepo: IMermaRepository = mermaRepository,
    private productoRepo: IProductoRepository = productoRepository,
  ) {}

  async registrarMerma(empleado: ActorMermas, data: RegistrarMermaInput): Promise<MermaDto> {
    const idPro = idValido(data.idPro);
    if (!idPro) {
      throw errorFuncional('El producto especificado no es válido', 400);
    }

    const cantidad = Number(data.cantidad);
    if (isNaN(cantidad) || cantidad <= 0) {
      throw errorFuncional('La cantidad a mermar debe ser mayor a cero', 400);
    }

    const idSuc = empleado.idSuc;
    const producto = await this.productoRepo.getProductoById(idPro, idSuc);
    if (!producto) {
      throw errorFuncional('El producto no existe en el catálogo', 404);
    }

    const forzar = Boolean(data.forzarMerma);
    if (!forzar && producto.existenciaPro < cantidad) {
      throw errorFuncional(
        `Existencias insuficientes para merma de "${producto.nombrePro}". Existencia actual: ${producto.existenciaPro}, solicitada: ${cantidad}`,
        400,
      );
    }

    const costoUnitarioCentavos = aCentavos(producto.costoPro ?? 0) ?? 0;
    const costoTotalCentavos = multiplicarCentavos(costoUnitarioCentavos, cantidad);
    const costoUnitario = deCentavos(costoUnitarioCentavos);
    const costoTotal = deCentavos(costoTotalCentavos);
    const precioVentaUnitario = Number(producto.precioVentaPro || 0);

    const idProv = data.idProv ? idValido(data.idProv) : null;
    const estado = data.estado || (data.tipo === 'DEVOLUCION_PROVEEDOR' ? 'PENDIENTE_REPOSICION' : 'APLICADO');

    const nuevaMerma = await this.mermaRepo.createMerma({
      uuidMerma: data.uuidMerma || null,
      idSuc,
      idEmp: empleado.idEmp,
      empleadoNombre: empleado.nombre || 'Empleado',
      idPro,
      productoNombre: producto.nombrePro,
      codigoQR: producto.codigoQR || null,
      cantidad,
      tipo: data.tipo,
      motivo: data.motivo.trim(),
      costoUnitario,
      costoTotal,
      precioVentaUnitario,
      idProv: idProv || null,
      proveedorNombre: null,
      estado,
      forzarMerma: forzar,
    });

    const normalizada = normalizarMerma(nuevaMerma);
    if (!normalizada) throw errorFuncional('No fue posible normalizar la merma', 500);
    return normalizada;
  }

  async listarMermas(idSuc: number, query: MermaListQuery): Promise<MermaDto[]> {
    const options: {
      tipo?: string;
      estado?: string;
      idProv?: number;
      fechaDesde?: string;
      fechaHasta?: string;
    } = {};
    if (query.tipo) options.tipo = query.tipo;
    if (query.estado) options.estado = query.estado;
    if (query.idProv) {
      const parsedProv = idValido(query.idProv);
      if (parsedProv) options.idProv = parsedProv;
    }
    if (query.fechaDesde) options.fechaDesde = query.fechaDesde;
    if (query.fechaHasta) options.fechaHasta = query.fechaHasta;

    const items = await this.mermaRepo.listMermas(idSuc, options);
    return normalizarMermas(items);
  }

  async obtenerPorId(idMermaInput: string | number, idSuc: number): Promise<MermaDto> {
    const idMerma = idValido(idMermaInput);
    if (!idMerma) {
      throw errorFuncional('Identificador de merma no válido', 400);
    }

    const merma = await this.mermaRepo.getMermaById(idMerma, idSuc);
    if (!merma) {
      throw errorFuncional('Merma no encontrada', 404);
    }

    const normalizada = normalizarMerma(merma);
    if (!normalizada) throw errorFuncional('No fue posible normalizar la merma', 500);
    return normalizada;
  }

  async actualizarEstado(
    idMermaInput: string | number,
    estado: 'APLICADO' | 'PENDIENTE_REPOSICION' | 'DEVUELTO_PROVEEDOR',
    idSuc: number,
  ): Promise<MermaDto> {
    const idMerma = idValido(idMermaInput);
    if (!idMerma) {
      throw errorFuncional('Identificador de merma no válido', 400);
    }

    const actualizada = await this.mermaRepo.updateEstadoMerma(idMerma, estado, idSuc);
    if (!actualizada) {
      throw errorFuncional('Merma no encontrada', 404);
    }

    const normalizada = normalizarMerma(actualizada);
    if (!normalizada) throw errorFuncional('No fue posible normalizar la merma', 500);
    return normalizada;
  }

  async obtenerResumen(idSuc: number, query?: { fechaDesde?: string; fechaHasta?: string }) {
    const items = await this.mermaRepo.listMermas(idSuc, query);

    let totalPerdidaCentavos = 0;
    let totalPiezas = 0;
    let totalDevolucionesPendientesCentavos = 0;
    let piezasDevolucionesPendientes = 0;

    const porTipo: Record<string, { conteo: number; piezas: number; costoTotal: number }> = {
      CADUCADO: { conteo: 0, piezas: 0, costoTotal: 0 },
      DANADO: { conteo: 0, piezas: 0, costoTotal: 0 },
      DEVOLUCION_PROVEEDOR: { conteo: 0, piezas: 0, costoTotal: 0 },
      CONSUMO_INTERNO: { conteo: 0, piezas: 0, costoTotal: 0 },
      OTRO: { conteo: 0, piezas: 0, costoTotal: 0 },
    };

    const agrupadoProductos: Record<number, { idPro: number; nombre: string; cantidad: number; costoTotal: number }> =
      {};

    for (const m of items) {
      const cant = Number(m.cantidad || 0);
      const costoCentavos = aCentavos(m.costoTotal) ?? 0;

      totalPiezas += cant;

      if (m.tipo === 'DEVOLUCION_PROVEEDOR' && m.estado === 'PENDIENTE_REPOSICION') {
        totalDevolucionesPendientesCentavos += costoCentavos;
        piezasDevolucionesPendientes += cant;
      } else {
        totalPerdidaCentavos += costoCentavos;
      }

      const tipoKey = porTipo[m.tipo] ? m.tipo : 'OTRO';
      porTipo[tipoKey].conteo += 1;
      porTipo[tipoKey].piezas += cant;
      porTipo[tipoKey].costoTotal = deCentavos((aCentavos(porTipo[tipoKey].costoTotal) ?? 0) + costoCentavos);

      if (!agrupadoProductos[m.idPro]) {
        agrupadoProductos[m.idPro] = {
          idPro: m.idPro,
          nombre: m.productoNombre,
          cantidad: 0,
          costoTotal: 0,
        };
      }
      agrupadoProductos[m.idPro].cantidad += cant;
      agrupadoProductos[m.idPro].costoTotal = deCentavos(
        (aCentavos(agrupadoProductos[m.idPro].costoTotal) ?? 0) + costoCentavos,
      );
    }

    const topProductos = Object.values(agrupadoProductos)
      .sort((a, b) => b.costoTotal - a.costoTotal)
      .slice(0, 10);

    return {
      totalPerdida: deCentavos(totalPerdidaCentavos),
      totalPiezas,
      totalDevolucionesPendientes: deCentavos(totalDevolucionesPendientesCentavos),
      piezasDevolucionesPendientes,
      porTipo,
      topProductos,
      totalRegistros: items.length,
    };
  }
}

export const mermasService = new MermasService();
