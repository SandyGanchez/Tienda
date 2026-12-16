import { Request, Response } from 'express';
import { configuracionService, IConfiguracionService } from './configuracion.service';
import { idValido } from '../../utils/formatters';

export class ConfiguracionController {
  constructor(private service: IConfiguracionService = configuracionService) {}

  async obtenerAdmin(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc) {
      res.status(409).json({ message: 'El administrador no tiene una sucursal asignada.' });
      return;
    }
    const configuracion = await this.service.obtenerAdmin(idSuc);
    res.json({ configuracion });
  }

  async actualizarAdmin(req: Request, res: Response): Promise<void> {
    const idSuc = idValido(req.empleado?.idSuc);
    if (!idSuc) {
      res.status(409).json({ message: 'El administrador no tiene una sucursal asignada.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const configuracion = await this.service.actualizarAdmin(idSuc, body);
    res.json({ configuracion });
  }

  async obtenerCliente(_req: Request, res: Response): Promise<void> {
    const configuracion = await this.service.obtenerCliente();
    res.json({ configuracion });
  }
}

export const configuracionController = new ConfiguracionController();
