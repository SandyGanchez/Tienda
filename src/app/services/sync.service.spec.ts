import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of } from 'rxjs';
import { AuthService } from './auth.service';
import { SqliteService } from './sqlite.service';
import { SyncService } from './sync.service';
import { SyncHandlerRegistry } from './sync/sync-handler.registry';
import { VentaService } from './venta.service';

describe('SyncService (offline → sync → conflicto)', () => {
  let service: SyncService;
  let cola: Array<{
    id: string;
    tipo: string;
    uuid: string;
    payload: string;
    orden: number;
    estado: 'PENDIENTE' | 'SINCRONIZADA' | 'CONFLICTO' | 'DESCARTADA';
    error: string | null;
  }>;
  let handler: { tipo: string; ejecutar: jasmine.Spy };
  let sqlite: {
    disponible: boolean;
    initDB: jasmine.Spy;
    pendientesSync: jasmine.Spy;
    actualizarCola: jasmine.Spy;
    actualizarPayloadCola: jasmine.Spy;
    marcarEntidadSync: jasmine.Spy;
    sincronizarCatalogo: jasmine.Spy;
  };
  let ventas: { productos: jasmine.Spy };
  let auth: { estaAutenticado: jasmine.Spy; modo: string | null; token: string | null };

  beforeEach(() => {
    cola = [
      {
        id: '1',
        tipo: 'VENTA',
        uuid: 'venta-uuid-1',
        payload: JSON.stringify({ uuidVenta: 'venta-uuid-1', metodoPago: 'EFECTIVO' }),
        orden: 1,
        estado: 'PENDIENTE',
        error: null,
      },
    ];
    handler = { tipo: 'VENTA', ejecutar: jasmine.createSpy('ejecutar').and.returnValue(Promise.resolve()) };
    sqlite = {
      disponible: false,
      initDB: jasmine.createSpy('initDB').and.returnValue(Promise.resolve()),
      pendientesSync: jasmine
        .createSpy('pendientesSync')
        .and.callFake(() => Promise.resolve(cola.map((x) => ({ ...x })))),
      actualizarCola: jasmine
        .createSpy('actualizarCola')
        .and.callFake((uuid: string, estado: (typeof cola)[number]['estado'], error: string | null = null) => {
          const item = cola.find((x) => x.uuid === uuid);
          if (item) {
            item.estado = estado;
            item.error = error;
          }
          return Promise.resolve();
        }),
      actualizarPayloadCola: jasmine
        .createSpy('actualizarPayloadCola')
        .and.callFake((uuid: string, payload: unknown) => {
          const item = cola.find((x) => x.uuid === uuid);
          if (item) item.payload = JSON.stringify(payload);
          return Promise.resolve();
        }),
      marcarEntidadSync: jasmine.createSpy('marcarEntidadSync').and.returnValue(Promise.resolve()),
      sincronizarCatalogo: jasmine.createSpy('sincronizarCatalogo').and.returnValue(Promise.resolve()),
    };
    ventas = { productos: jasmine.createSpy('productos').and.returnValue(of([])) };
    auth = {
      estaAutenticado: jasmine.createSpy('estaAutenticado').and.returnValue(true),
      modo: 'online',
      token: 'jwt',
    };

    TestBed.configureTestingModule({
      providers: [
        SyncService,
        { provide: SqliteService, useValue: sqlite },
        { provide: VentaService, useValue: ventas },
        { provide: AuthService, useValue: auth },
        { provide: SyncHandlerRegistry, useValue: { obtener: () => handler } },
      ],
    });
    service = TestBed.inject(SyncService);
    sqlite.disponible = true;
  });

  it('sincroniza una venta pendiente y actualiza la cola y contadores', async () => {
    await service.sincronizarPendientes();

    expect(handler.ejecutar).toHaveBeenCalledTimes(1);
    expect(cola[0].estado).toBe('SINCRONIZADA');
    expect(sqlite.marcarEntidadSync).toHaveBeenCalledWith('VENTA', 'venta-uuid-1', 'SINCRONIZADA');
    expect(ventas.productos).toHaveBeenCalled();
    expect(service.estadoConexion().pendientes).toBe(0);
    expect(service.estadoConexion().conflictos).toBe(0);
  });

  it('marca CONFLICTO ante 409 de stock y permite descartar el conflicto', async () => {
    handler.ejecutar.and.returnValue(
      Promise.reject(new HttpErrorResponse({ status: 409, error: { message: 'Stock insuficiente' } })),
    );

    await service.sincronizarPendientes();

    expect(cola[0].estado).toBe('CONFLICTO');
    expect(cola[0].error).toBe('Stock insuficiente');
    expect(sqlite.marcarEntidadSync).toHaveBeenCalledWith('VENTA', 'venta-uuid-1', 'CONFLICTO', 'Stock insuficiente');
    expect(service.estadoConexion().conflictos).toBe(1);
    expect(service.estadoConexion().pendientes).toBe(0);

    await service.descartarConflicto('venta-uuid-1', 'Revisado por cajero');
    expect(cola[0].estado).toBe('DESCARTADA');
    expect(service.estadoConexion().conflictos).toBe(0);
  });

  it('no sincroniza sin sesión online con JWT real', async () => {
    auth.token = null;
    await service.sincronizarPendientes();
    expect(handler.ejecutar).not.toHaveBeenCalled();
    expect(cola[0].estado).toBe('PENDIENTE');
  });
});
