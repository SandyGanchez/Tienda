import { Request, Response } from 'express';
import { empleadosService, IEmpleadosService } from './empleados.service';
import { idValido } from '../../utils/formatters';

export class EmpleadosController {
  constructor(private service: IEmpleadosService = empleadosService) {}

  async listar(_req: Request, res: Response): Promise<void> {
    const empleados = await this.service.listar();
    res.json(empleados);
  }

  async crear(req: Request, res: Response): Promise<void> {
    const body = (req.body || {}) as Record<string, unknown>;
    const empleado = await this.service.crear(body);
    res.status(201).json(empleado);
  }

  async actualizar(req: Request, res: Response): Promise<void> {
    const idEmp = idValido(req.params.id);
    if (!idEmp) {
      res.status(400).json({ message: 'El ID del empleado no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const empleado = await this.service.actualizar(idEmp, body);
    res.json(empleado);
  }

  async cambiarEstado(req: Request, res: Response): Promise<void> {
    const idEmp = idValido(req.params.id);
    if (!idEmp) {
      res.status(400).json({ message: 'El ID del empleado no es válido' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const estado = body.estado === true || body.estado === 1;
    const idEmpSesion = req.empleado?.idEmp || 0;

    const empleado = await this.service.cambiarEstado(idEmp, idEmpSesion, estado);
    res.json(empleado);
  }
}

export const empleadosController = new EmpleadosController();
