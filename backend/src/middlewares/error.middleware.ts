import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError } from '../errors/app-error';
import { logError } from '../utils/logger';

function esRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null;
}

function nombreDeError(error: unknown): string {
  if (error instanceof Error) return error.name;
  if (esRegistro(error) && typeof error.name === 'string') return error.name;
  return '';
}

function mensajeDeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (esRegistro(error) && typeof error.message === 'string') return error.message;
  return '';
}

function esErrorTransaccionDynamo(error: unknown): boolean {
  const nombre = nombreDeError(error);
  return nombre === 'TransactionCanceledException' || nombre === 'ConditionalCheckFailedException';
}

export function errorServidor(
  res: Response,
  error: unknown,
  mensajeFallback = 'Ocurrió un error interno en el servidor',
): Response {
  const statusInicial =
    esRegistro(error) && typeof error.status === 'number' && Number.isInteger(error.status) ? error.status : 500;
  logError('error_servidor', {
    requestId: res.locals?.requestId,
    errorName: nombreDeError(error),
    errorMessage: mensajeDeError(error),
    status: statusInicial,
  });

  if (error instanceof ZodError) {
    const detalles = error.issues.map((issue) => ({
      campo: issue.path.length > 0 ? issue.path.map(String).join('.') : '',
      mensaje: issue.message,
    }));
    return res.status(400).json({
      message: detalles[0]?.mensaje || 'Datos de entrada no válidos',
      errores: detalles,
    });
  }

  if (esErrorTransaccionDynamo(error) && !(error instanceof AppError)) {
    const mensaje = mensajeDeError(error);
    return res.status(409).json({
      message:
        mensaje && !mensaje.includes('Transaction cancelled')
          ? mensaje
          : 'Conflicto de concurrencia o elemento duplicado en la base de datos',
    });
  }

  if (error instanceof AppError) {
    return res.status(error.status).json({
      message: error.message,
      ...(error.payload !== undefined ? { payload: error.payload } : {}),
    });
  }

  const status =
    esRegistro(error) && typeof error.status === 'number' && Number.isInteger(error.status) ? error.status : 500;
  const rawMessage = mensajeDeError(error);
  const message = status >= 500 && env.NODE_ENV === 'production' ? mensajeFallback : rawMessage || mensajeFallback;
  const payload = esRegistro(error) ? error.payload : undefined;
  return res.status(status).json({
    message,
    ...(payload !== undefined ? { payload } : {}),
  });
}

export function notFoundHandler(req: Request, res: Response): Response {
  return res.status(404).json({ message: `Ruta no encontrada: ${req.method} ${req.originalUrl}` });
}

export function globalErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  errorServidor(res, err);
}
