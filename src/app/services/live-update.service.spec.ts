import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { ToastService } from '../shared/ui/toast.service';
import { LiveUpdateService } from './live-update.service';
import { LOCAL_NOTIFICATIONS } from './tokens';

interface LiveUpdatePrivado {
  actualizarNotificacionProgreso(progreso: number, version: string): Promise<void>;
  finalizarNotificacionProgreso(version: string): Promise<void>;
}

function privado(servicio: LiveUpdateService): LiveUpdatePrivado {
  return servicio as unknown as LiveUpdatePrivado;
}

describe('LiveUpdateService · notificaciones de progreso OTA', () => {
  let servicio: LiveUpdateService;
  let localNotifications: {
    checkPermissions: jasmine.Spy;
    schedule: jasmine.Spy;
    requestPermissions: jasmine.Spy;
  };

  beforeEach(() => {
    localNotifications = {
      checkPermissions: jasmine.createSpy('checkPermissions').and.resolveTo({ display: 'prompt' }),
      schedule: jasmine.createSpy('schedule').and.resolveTo({}),
      requestPermissions: jasmine.createSpy('requestPermissions').and.resolveTo({ display: 'granted' }),
    };
    TestBed.configureTestingModule({
      providers: [
        LiveUpdateService,
        { provide: ToastService, useValue: { create: jasmine.createSpy('create') } },
        { provide: LOCAL_NOTIFICATIONS, useValue: localNotifications },
      ],
    });
    spyOn(Capacitor, 'isNativePlatform').and.returnValue(true);
    servicio = TestBed.inject(LiveUpdateService);
  });

  it('no programa notificaciones ni pide permiso al descargar OTA sin permiso concedido', async () => {
    await privado(servicio).actualizarNotificacionProgreso(50, '20261218.050000');
    await privado(servicio).finalizarNotificacionProgreso('20261218.050000');

    expect(localNotifications.checkPermissions).toHaveBeenCalled();
    expect(localNotifications.schedule).not.toHaveBeenCalled();
    expect(localNotifications.requestPermissions).not.toHaveBeenCalled();
  });

  it('programa progreso y aviso final solo si el permiso ya fue concedido', async () => {
    localNotifications.checkPermissions.and.resolveTo({ display: 'granted' });

    await privado(servicio).actualizarNotificacionProgreso(50, '20261218.050000');
    await privado(servicio).finalizarNotificacionProgreso('20261218.050000');

    expect(localNotifications.schedule).toHaveBeenCalledTimes(2);
    expect(localNotifications.schedule.calls.argsFor(0)[0]).toEqual(
      jasmine.objectContaining({
        notifications: [
          jasmine.objectContaining({
            id: 9999,
            title: 'Actualizando Tienda Doña Paty',
            body: 'Descargando actualización (v20261218.050000): 50%',
            ongoing: true,
            channelId: 'actualizaciones_channel',
          }),
        ],
      }),
    );
    expect(localNotifications.schedule.calls.argsFor(1)[0]).toEqual(
      jasmine.objectContaining({
        notifications: [
          jasmine.objectContaining({
            id: 9999,
            title: '¡Actualización lista!',
            ongoing: false,
            channelId: 'actualizaciones_channel',
          }),
        ],
      }),
    );
    expect(localNotifications.requestPermissions).not.toHaveBeenCalled();
  });

  it('si checkPermissions falla, omite la notificación sin romper la descarga', async () => {
    localNotifications.checkPermissions.and.rejectWith(new Error('puente caído'));

    await expectAsync(privado(servicio).actualizarNotificacionProgreso(10, '20261218.050001')).toBeResolved();
    expect(localNotifications.schedule).not.toHaveBeenCalled();
  });
});
