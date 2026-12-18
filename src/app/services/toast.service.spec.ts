import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular';
import { DeduplicatingToastController } from './toast.service';

function toastFalso() {
  const dismiss = jasmine.createSpy('dismiss');
  return {
    dismiss,
    onDidDismiss: jasmine.createSpy('onDidDismiss').and.returnValue(new Promise<void>(() => undefined)),
  };
}

describe('DeduplicatingToastController', () => {
  let controller: DeduplicatingToastController;
  let createPadre: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: ToastController, useClass: DeduplicatingToastController }],
    });
    controller = TestBed.inject(ToastController) as DeduplicatingToastController;
    createPadre = spyOn(ToastController.prototype, 'create');
  });

  it('descartar el toast anterior antes de crear el siguiente', async () => {
    const primero = toastFalso();
    const segundo = toastFalso();
    createPadre.and.returnValues(Promise.resolve(primero), Promise.resolve(segundo));

    const t1 = await controller.create({ message: 'Primero' });
    const t2 = await controller.create({ message: 'Segundo' });

    expect(t1).toBe(primero as unknown as HTMLIonToastElement);
    expect(t2).toBe(segundo as unknown as HTMLIonToastElement);
    expect(primero.dismiss).toHaveBeenCalledTimes(1);
    expect(createPadre).toHaveBeenCalledTimes(2);
  });

  it('serializa creaciones concurrentes para que no queden dos toasts visibles', async () => {
    const primero = toastFalso();
    const segundo = toastFalso();
    let resolverPrimero!: (toast: unknown) => void;
    createPadre.and.returnValues(new Promise((resolve) => (resolverPrimero = resolve)), Promise.resolve(segundo));

    const p1 = controller.create({ message: 'Primero' });
    const p2 = controller.create({ message: 'Segundo' });
    resolverPrimero(primero);

    await Promise.all([p1, p2]);

    expect(primero.dismiss).toHaveBeenCalledTimes(1);
    expect(createPadre).toHaveBeenCalledTimes(2);
  });

  it('sigue creando toasts si descartar el anterior falla', async () => {
    const primero = toastFalso();
    primero.dismiss.and.returnValue(Promise.reject(new Error('ya cerrado')));
    const segundo = toastFalso();
    createPadre.and.returnValues(Promise.resolve(primero), Promise.resolve(segundo));

    await controller.create({ message: 'Primero' });
    const t2 = await controller.create({ message: 'Segundo' });

    expect(t2).toBe(segundo as unknown as HTMLIonToastElement);
  });

  it('ignora dismiss tardío de un toast que ya no es el actual', async () => {
    const primero = toastFalso();
    let resolverDismissPrimero!: () => void;
    primero.onDidDismiss.and.returnValue(
      new Promise<void>((resolve) => {
        resolverDismissPrimero = resolve;
      }),
    );
    const segundo = toastFalso();
    const tercero = toastFalso();
    createPadre.and.returnValues(Promise.resolve(primero), Promise.resolve(segundo), Promise.resolve(tercero));

    await controller.create({ message: 'Primero' });
    await controller.create({ message: 'Segundo' });
    resolverDismissPrimero();
    await Promise.resolve();
    await controller.create({ message: 'Tercero' });

    expect(primero.dismiss).toHaveBeenCalledTimes(1);
    expect(segundo.dismiss).toHaveBeenCalledTimes(1);
    expect(tercero.dismiss).not.toHaveBeenCalled();
  });
});
