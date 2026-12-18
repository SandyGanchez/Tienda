import { Injectable } from '@angular/core';
import { ToastController } from '@ionic/angular';

/**
 * Evita que los avisos/errores se apilen: serializa la creación de toasts y
 * descarta el anterior antes de crear uno nuevo. Se registra globalmente sobre
 * ToastController para cubrir todas las páginas, incluso si una acción se
 * dispara más de una vez.
 */
@Injectable({ providedIn: 'root' })
export class DeduplicatingToastController extends ToastController {
  private actual: HTMLIonToastElement | null = null;
  private cola: Promise<unknown> = Promise.resolve();

  override create(...args: Parameters<ToastController['create']>): Promise<HTMLIonToastElement> {
    const tarea = this.cola
      .catch(() => undefined)
      .then(async () => {
        await this.descartarActual();
        const toast = await super.create(...args);
        this.actual = toast;
        void toast.onDidDismiss().then(() => {
          if (this.actual === toast) this.actual = null;
        });
        return toast;
      });
    this.cola = tarea.catch(() => undefined);
    return tarea;
  }

  private async descartarActual(): Promise<void> {
    const actual = this.actual;
    this.actual = null;
    if (!actual) return;
    try {
      await actual.dismiss();
    } catch {
      // Toast ya cerrado
    }
  }
}
