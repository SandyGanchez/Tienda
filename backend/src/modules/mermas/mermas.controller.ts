import { Request, Response } from 'express';
import { mermasService, IMermasService, type MermaListQuery, type RegistrarMermaInput } from './mermas.service';

export class MermasController {
  constructor(private service: IMermasService = mermasService) {}

  async registrar(req: Request, res: Response): Promise<void> {
    if (!req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const merma = await this.service.registrarMerma(req.empleado, (req.body || {}) as RegistrarMermaInput);
    res.status(201).json(merma);
  }

  async listar(req: Request, res: Response): Promise<void> {
    if (!req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const query = (req.query || {}) as MermaListQuery;
    const mermas = await this.service.listarMermas(req.empleado.idSuc, query);
    res.json(mermas);
  }

  async resumen(req: Request, res: Response): Promise<void> {
    if (!req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const query = (req.query || {}) as { fechaDesde?: string; fechaHasta?: string };
    const resumen = await this.service.obtenerResumen(req.empleado.idSuc, query);
    res.json(resumen);
  }

  async detalle(req: Request, res: Response): Promise<void> {
    if (!req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const merma = await this.service.obtenerPorId(id, req.empleado.idSuc);
    res.json(merma);
  }

  async actualizarEstado(req: Request, res: Response): Promise<void> {
    if (!req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = (req.body || {}) as { estado: 'APLICADO' | 'PENDIENTE_REPOSICION' | 'DEVUELTO_PROVEEDOR' };
    const merma = await this.service.actualizarEstado(id, body.estado, req.empleado.idSuc);
    res.json(merma);
  }
}

export const mermasController = new MermasController();
