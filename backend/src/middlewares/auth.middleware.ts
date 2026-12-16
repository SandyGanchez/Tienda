import { Request, Response, NextFunction } from 'express';
import { clienteSeguro, verificarToken } from '../utils/security';
import { idValido } from '../utils/formatters';
import { authRepository } from '../db/repositories/auth.repository';
import { construirEmpleadoSesion } from '../utils/session.mapper';
import { ROL_ADMINISTRADOR, ROL_CAJERO, type Rol } from '../shared/roles';

function asignarCliente(req: Request, cliente: Parameters<typeof clienteSeguro>[0]): boolean {
  const seguro = clienteSeguro(cliente);
  if (!seguro || !cliente) return false;
  req.cliente = {
    ...seguro,
    nombreCliente: cliente.nombreCliente || '',
    apellidoPatCliente: cliente.apellidoPatCliente || null,
    apellidoMatCliente: cliente.apellidoMatCliente || null,
    correoCliente: cliente.correoCliente || '',
  };
  return true;
}

export async function autenticar(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1];

  if (!token) {
    res.status(401).json({ message: 'Sesión no válida' });
    return;
  }

  try {
    const payload = verificarToken(token);

    if (payload.tipo && payload.tipo !== 'EMPLEADO') {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const idEmp = idValido(payload.sub);
    if (!idEmp) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const empleado = await authRepository.findEmpleadoById(idEmp);
    if (!empleado || !empleado.estadoEmp) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const sesionEmpleado = construirEmpleadoSesion(empleado);
    if (!sesionEmpleado) {
      res.status(403).json({ message: 'Tu cuenta no tiene un cargo autorizado' });
      return;
    }
    req.empleado = sesionEmpleado;
    next();
  } catch {
    res.status(401).json({ message: 'Sesión no válida' });
  }
}

export async function autenticarCliente(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1];

  if (!token) {
    res.status(401).json({ message: 'Sesión no válida' });
    return;
  }

  try {
    const payload = verificarToken(token);

    if (payload.tipo !== 'CLIENTE') {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const idCliente = idValido(payload.sub);
    if (!idCliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const cliente = await authRepository.findClienteById(idCliente);
    if (!cliente || !cliente.estadoCliente) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    if (!asignarCliente(req, cliente)) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }
    next();
  } catch {
    res.status(401).json({ message: 'Sesión no válida' });
  }
}

export function autorizarRoles(...roles: Rol[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.empleado?.cargo && roles.includes(req.empleado.cargo)) {
      next();
      return;
    }
    res.status(403).json({ message: 'No tienes permisos para realizar esta acción' });
  };
}

export const soloAdministrador = autorizarRoles(ROL_ADMINISTRADOR);
export const rolesPos = autorizarRoles(ROL_ADMINISTRADOR, ROL_CAJERO);

export async function autenticarCualquiera(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1];

  if (!token) {
    res.status(401).json({ message: 'Sesión no válida' });
    return;
  }

  try {
    const payload = verificarToken(token);

    if (payload.tipo === 'CLIENTE') {
      const idCliente = idValido(payload.sub);
      if (!idCliente) {
        res.status(401).json({ message: 'Sesión no válida' });
        return;
      }

      const cliente = await authRepository.findClienteById(idCliente);
      if (!cliente || !cliente.estadoCliente) {
        res.status(401).json({ message: 'Sesión no válida' });
        return;
      }

      if (!asignarCliente(req, cliente)) {
        res.status(401).json({ message: 'Sesión no válida' });
        return;
      }
      next();
      return;
    }

    const idEmp = idValido(payload.sub);
    if (!idEmp) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const empleado = await authRepository.findEmpleadoById(idEmp);
    if (!empleado || !empleado.estadoEmp) {
      res.status(401).json({ message: 'Sesión no válida' });
      return;
    }

    const sesionEmpleado = construirEmpleadoSesion(empleado);
    if (!sesionEmpleado) {
      res.status(403).json({ message: 'Tu cuenta no tiene un cargo autorizado' });
      return;
    }
    req.empleado = sesionEmpleado;
    next();
  } catch {
    res.status(401).json({ message: 'Sesión no válida' });
  }
}
