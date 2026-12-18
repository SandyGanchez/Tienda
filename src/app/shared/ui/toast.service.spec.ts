import { TestBed } from '@angular/core/testing';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ToastService);
  });

  it('mantiene un único toast activo y cierra el anterior al presentar otro', async () => {
    const primero = await service.create({ message: 'Primero', duration: 0 });
    const segundo = await service.create({ message: 'Segundo', duration: 0 });
    await primero.present();
    expect(service.current()?.options.message).toBe('Primero');

    const cierrePrimero = primero.onDidDismiss();
    await segundo.present();
    expect(service.current()?.options.message).toBe('Segundo');
    expect((await cierrePrimero).role).toBe('superseded');
  });

  it('auto-cierra el toast al vencer su duración', async () => {
    jasmine.clock().install();
    try {
      const ref = await service.create({ message: 'Temporal', duration: 1000 });
      await ref.present();
      expect(service.current()).not.toBeNull();
      jasmine.clock().tick(1001);
      expect(service.current()).toBeNull();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('ejecuta el handler del botón y permite cancelar el cierre devolviendo false', async () => {
    const handler = jasmine.createSpy('handler').and.returnValue(Promise.resolve(false));
    const ref = await service.create({ message: 'Acción', duration: 0, buttons: [{ text: 'Hacer', handler }] });
    await ref.present();
    const id = service.current()!.id;
    await service.ejecutarBoton(id, { text: 'Hacer', handler });
    expect(handler).toHaveBeenCalled();
    expect(service.current()).not.toBeNull();

    await service.ejecutarBoton(id, { text: 'Cerrar', role: 'cancel' });
    expect(service.current()).toBeNull();
  });
});
