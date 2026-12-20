import { Request, Response } from 'express';
import { clientesService, IClientesService, type FiltrosClientes } from './clientes.service';
import { idValido, texto } from '../../utils/formatters';
import { SUCURSAL_POR_DEFECTO } from '../../config/sucursal';

export class ClientesController {
  constructor(private service: IClientesService = clientesService) {}

  private parsearFiltros(req: Request): FiltrosClientes {
    const query = (req?.query || {}) as Record<string, unknown>;
    const estado = texto(query['estado']);
    const deuda = texto(query['deuda']);
    return {
      q: texto(query['q']) || null,
      estado: estado === 'activos' || estado === 'inactivos' ? estado : 'todos',
      deuda: deuda === 'con-deuda' || deuda === 'sin-deuda' ? deuda : 'todas',
    };
  }

  async listar(req: Request, res: Response): Promise<void> {
    const clientes = await this.service.listar(this.parsearFiltros(req));
    res.json(clientes);
  }

  async obtener(req: Request, res: Response): Promise<void> {
    const idCliente = idValido(req.params.id);
    if (!idCliente) {
      res.status(400).json({ message: 'El ID del cliente no es válido' });
      return;
    }
    const cliente = await this.service.obtener(idCliente);
    res.json(cliente);
  }

  async crear(req: Request, res: Response): Promise<void> {
    const body = (req.body || {}) as Record<string, unknown>;
    const actor = {
      idEmp: req.empleado?.idEmp || 0,
      idSuc: req.empleado?.idSuc || SUCURSAL_POR_DEFECTO,
      nombre: req.empleado?.nombre || 'Administrador',
    };
    const cliente = await this.service.crear(actor, body);
    res.status(201).json(cliente);
  }

  async actualizar(req: Request, res: Response): Promise<void> {
    const idCliente = idValido(req.params.id);
    if (!idCliente) {
      res.status(400).json({ message: 'El ID del cliente no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const cliente = await this.service.actualizar(idCliente, body);
    res.json(cliente);
  }

  async cambiarEstado(req: Request, res: Response): Promise<void> {
    const idCliente = idValido(req.params.id);
    if (!idCliente) {
      res.status(400).json({ message: 'El ID del cliente no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.estado !== 'boolean') {
      res.status(400).json({ message: 'El estado del cliente es obligatorio' });
      return;
    }
    const cliente = await this.service.cambiarEstado(idCliente, body.estado);
    res.json(cliente);
  }
}

export const clientesController = new ClientesController();
