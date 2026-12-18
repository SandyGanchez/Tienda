import { Injectable, signal } from '@angular/core';

export type ToastPosition = 'top' | 'bottom' | 'middle';

export interface ToastButton {
  text?: string;
  icon?: string;
  side?: 'start' | 'end';
  role?: string;
  handler?: () => boolean | void | Promise<boolean | void>;
}

export interface ToastOptions {
  header?: string;
  message?: string;
  duration?: number;
  position?: ToastPosition;
  color?: string;
  cssClass?: string | string[];
  buttons?: ToastButton[];
  [key: string]: unknown;
}

export interface ToastDismissDetail {
  role?: string;
  data?: unknown;
}

export interface ToastRef {
  present(): Promise<void>;
  dismiss(data?: unknown, role?: string): Promise<void>;
  onDidDismiss(): Promise<ToastDismissDetail>;
}

interface ToastState {
  id: number;
  options: ToastOptions;
}

/**
 * Servicio de toasts propio del UI kit (sin Ionic).
 * Mantiene un único toast activo: al presentar uno nuevo se cierra el anterior
 * para evitar avisos apilados.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly _current = signal<ToastState | null>(null);
  readonly current = this._current.asReadonly();

  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private activeResolve: ((detail: ToastDismissDetail) => void) | null = null;

  async create(options: ToastOptions = {}): Promise<ToastRef> {
    const id = this.nextId++;
    let resolveDismiss!: (detail: ToastDismissDetail) => void;
    const dismissPromise = new Promise<ToastDismissDetail>((resolve) => {
      resolveDismiss = resolve;
    });

    return {
      present: async () => {
        this.mostrar(id, options, resolveDismiss);
      },
      dismiss: async (data?: unknown, role?: string) => {
        if (this._current()?.id === id) {
          this.ocultar(id, { data, role });
        } else {
          resolveDismiss({ data, role });
        }
      },
      onDidDismiss: () => dismissPromise,
    };
  }

  async ejecutarBoton(id: number, button: ToastButton): Promise<void> {
    if (this._current()?.id !== id) return;
    let cerrar = true;
    if (button.handler) {
      try {
        const resultado = await button.handler();
        cerrar = resultado !== false;
      } catch {
        cerrar = true;
      }
    }
    if (cerrar) {
      this.ocultar(id, { role: button.role || 'dismiss' });
    }
  }

  private mostrar(id: number, options: ToastOptions, resolveDismiss: (detail: ToastDismissDetail) => void): void {
    const anterior = this._current();
    if (anterior) {
      this.ocultar(anterior.id, { role: 'superseded' });
    }
    this.limpiarTimer();
    this.activeResolve = resolveDismiss;
    this._current.set({ id, options });
    const duracion = options.duration === undefined ? 3000 : Number(options.duration);
    if (Number.isFinite(duracion) && duracion > 0) {
      this.timer = setTimeout(() => this.ocultar(id, { role: 'timeout' }), duracion);
    }
  }

  private ocultar(id: number, detail: ToastDismissDetail): void {
    if (this._current()?.id !== id) return;
    this.limpiarTimer();
    const resolver = this.activeResolve;
    this.activeResolve = null;
    this._current.set(null);
    resolver?.(detail);
  }

  private limpiarTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
