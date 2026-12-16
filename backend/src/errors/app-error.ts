export interface AppErrorOptions {
  payload?: unknown;
  codigo?: string;
}

/**
 * Error funcional tipado que el middleware global traduce a una respuesta HTTP.
 */
export class AppError extends Error {
  readonly status: number;
  readonly payload?: unknown;
  readonly codigo?: string;

  constructor(message: string, status = 400, options: AppErrorOptions = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    if (options.payload !== undefined) this.payload = options.payload;
    if (options.codigo !== undefined) this.codigo = options.codigo;
  }
}

export function errorFuncional(message: string, status = 400, payload?: unknown): AppError {
  return new AppError(message, status, payload !== undefined ? { payload } : {});
}

export function esErrorAplicacion(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function nombreError(error: unknown): string {
  return error instanceof Error ? error.name : '';
}

export function mensajeError(error: unknown): string {
  return error instanceof Error ? error.message : '';
}
