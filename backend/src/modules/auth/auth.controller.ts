import { Request, Response } from 'express';
import { authService, type IAuthService } from './auth.service';
import { empleadoSeguro, clienteSeguro } from '../../utils/security';
import { texto } from '../../utils/formatters';

export class AuthController {
  constructor(private service: IAuthService = authService) {}

  async login(req: Request, res: Response): Promise<void> {
    const result = await this.service.loginEmpleado(req.body?.correo, req.body?.password);
    res.json(result);
  }

  async googleEmpleado(req: Request, res: Response): Promise<void> {
    const token = texto(req.body?.idToken) || texto(req.body?.credential);
    const result = await this.service.googleAuthEmpleado(token);
    res.json(result);
  }

  async googleCliente(req: Request, res: Response): Promise<void> {
    const token = texto(req.body?.idToken) || texto(req.body?.credential);
    const result = await this.service.googleAuthCliente(token);
    res.json(result);
  }

  meEmpleado(req: Request, res: Response): void {
    if (!req.empleado) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    res.json({ empleado: empleadoSeguro(req.empleado) });
  }

  meCliente(req: Request, res: Response): void {
    if (!req.cliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    res.json({ cliente: clienteSeguro(req.cliente) || req.cliente });
  }
}

export const authController = new AuthController();
