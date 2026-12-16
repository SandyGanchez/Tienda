import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';

function formatearErrores(error: ZodError) {
  return error.issues.map((issue) => ({
    campo: issue.path.length > 0 ? issue.path.map(String).join('.') : '',
    mensaje: issue.message,
  }));
}

function definirPropiedad(req: Request, propiedad: 'query' | 'params', valor: unknown): void {
  Object.defineProperty(req, propiedad, {
    value: valor,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

export function validarBody(schema: ZodSchema) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      req.body = await schema.parseAsync(req.body);
      next();
    } catch (err: unknown) {
      if (err instanceof ZodError) {
        const detalles = formatearErrores(err);
        res.status(400).json({
          message: detalles[0]?.mensaje || 'Datos de entrada no válidos',
          errores: detalles,
        });
        return;
      }
      next(err);
    }
  };
}

export function validarQuery(schema: ZodSchema) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = await schema.parseAsync(req.query);
      definirPropiedad(req, 'query', parsed);
      next();
    } catch (err: unknown) {
      if (err instanceof ZodError) {
        const detalles = formatearErrores(err);
        res.status(400).json({
          message: detalles[0]?.mensaje || 'Parámetros de consulta no válidos',
          errores: detalles,
        });
        return;
      }
      next(err);
    }
  };
}

export function validarParams(schema: ZodSchema) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = await schema.parseAsync(req.params);
      definirPropiedad(req, 'params', parsed);
      next();
    } catch (err: unknown) {
      if (err instanceof ZodError) {
        const detalles = formatearErrores(err);
        res.status(400).json({
          message: detalles[0]?.mensaje || 'Parámetros de ruta no válidos',
          errores: detalles,
        });
        return;
      }
      next(err);
    }
  };
}
