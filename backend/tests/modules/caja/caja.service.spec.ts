import { cajaService } from '../../../src/modules/caja/caja.service';
import { cajaRepository } from '../../../src/db/repositories/caja.repository';
import { ventaRepository } from '../../../src/db/repositories/venta.repository';

describe('CajaService Complete Coverage', () => {
  const dummySesion = {
    idSesionCaja: 1,
    idSuc: 1,
    idEmp: 1,
    fondoInicial: 500,
    totalVentas: 0,
    estado: 'ABIERTA' as const,
    fechaApertura: new Date().toISOString(),
    empleadoNombre: 'Cajero Uno',
  };

  beforeEach(() => {
    jest.spyOn(cajaRepository, 'getSesionByUuid').mockResolvedValue(null);
    jest.spyOn(cajaRepository, 'getMovimientoByUuid').mockResolvedValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('abrirCaja', () => {
    it('debe rechazar uuid o fondo inválido', async () => {
      await expect(cajaService.abrirCaja(1, 1, 'invalido', 100)).rejects.toMatchObject({
        status: 400,
      });
      await expect(cajaService.abrirCaja(1, 1, '11111111-1111-4111-8111-111111111111', -10)).rejects.toMatchObject({
        status: 400,
      });
    });

    it('debe rechazar si ya tiene una caja abierta', async () => {
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(dummySesion);

      await expect(cajaService.abrirCaja(1, 1, '11111111-1111-4111-8111-111111111111', 500)).rejects.toMatchObject({
        status: 409,
        message: 'Ya tienes una caja abierta.',
      });
    });

    it('debe crear una nueva caja exitosamente', async () => {
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(null);
      jest.spyOn(cajaRepository, 'abrirSesion').mockResolvedValue({
        ...dummySesion,
        idSesionCaja: 10,
      });

      const res = await cajaService.abrirCaja(1, 1, '11111111-1111-4111-8111-111111111111', 500);
      expect(res.id).toBeDefined();
      expect(res.estado).toBe('ABIERTA');
    });
  });

  describe('calcularResumenCaja y cerrarCaja', () => {
    it('debe calcular resumen y cerrar caja con y sin observaciones', async () => {
      await expect(cajaService.cerrarCaja(1, 1, -1)).rejects.toMatchObject({ status: 400 });
      await expect(cajaService.cerrarCaja(1, 1, 100, 'a'.repeat(1005))).rejects.toMatchObject({ status: 400 });

      // No abierta
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValueOnce(null);
      await expect(cajaService.cerrarCaja(1, 1, 100)).rejects.toMatchObject({ status: 409 });

      // Exito
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(dummySesion);
      jest.spyOn(ventaRepository, 'listVentas').mockResolvedValue([
        {
          idVenta: 1,
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 1,
          totalVenta: 100,
          metodoPago: 'EFECTIVO',
          fechaVenta: '',
          detalles: [],
        },
        {
          idVenta: 2,
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 1,
          totalVenta: 200,
          metodoPago: 'TARJETA',
          fechaVenta: '',
          detalles: [],
        },
        {
          idVenta: 3,
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 1,
          totalVenta: 50,
          metodoPago: 'TRANSFERENCIA',
          fechaVenta: '',
          detalles: [],
        },
      ]);
      jest.spyOn(cajaRepository, 'listMovimientos').mockResolvedValue([
        { tipoMovimiento: 'INGRESO', monto: 20 },
        { tipoMovimiento: 'RETIRO', monto: 10 },
      ] as any);
      jest.spyOn(cajaRepository, 'cerrarSesion').mockResolvedValue({
        ...dummySesion,
        estado: 'CERRADA',
        montoReal: 610,
        diferencia: 0,
      } as any);

      const cerrada = await cajaService.cerrarCaja(1, 1, 610, 'Cierre sin novedades');
      expect(cerrada.estado).toBe('CERRADA');
    });

    it('debe calcular totalFiado correctamente en el resumen de caja', async () => {
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(dummySesion);
      jest.spyOn(ventaRepository, 'listVentas').mockResolvedValue([
        {
          idVenta: 1,
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 1,
          totalVenta: 100,
          metodoPago: 'EFECTIVO',
          fechaVenta: '',
          detalles: [],
        },
        {
          idVenta: 2,
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 1,
          totalVenta: 75,
          metodoPago: 'FIADO',
          fechaVenta: '',
          detalles: [],
        },
      ]);
      jest.spyOn(cajaRepository, 'listMovimientos').mockResolvedValue([]);

      const resumen = await cajaService.calcularResumenCaja(dummySesion);
      expect(resumen.totalFiado).toBe(75);
      expect(resumen.totalEfectivo).toBe(100);
      expect(resumen.totalVentas).toBe(175);
      expect(resumen.efectivoEsperado).toBe(Number(dummySesion.fondoInicial) + 100);
    });

    it('calcula totales desde ventas/movimientos persistidos y reporta descuadres sin ocultarlos con Math.max', async () => {
      const cajaConAcumuladoresAltos = {
        ...dummySesion,
        fondoInicial: 100,
        totalVentas: 999,
        totalEfectivo: 999,
        numeroVentas: 9,
      };
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(cajaConAcumuladoresAltos);
      jest.spyOn(ventaRepository, 'listVentas').mockResolvedValue([
        {
          idVenta: 1,
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 1,
          totalVenta: 100,
          metodoPago: 'EFECTIVO',
          fechaVenta: '',
          detalles: [],
        } as any,
      ]);
      jest.spyOn(cajaRepository, 'listMovimientos').mockResolvedValue([]);

      const resumen = await cajaService.calcularResumenCaja(cajaConAcumuladoresAltos);
      expect(resumen.totalVentas).toBe(100);
      expect(resumen.totalEfectivo).toBe(100);
      expect(resumen.numeroVentas).toBe(1);
      expect(resumen.efectivoEsperado).toBe(200);
      expect(resumen.descuadres).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ campo: 'totalVentas', persistido: 100, acumulador: 999 }),
          expect.objectContaining({ campo: 'totalEfectivo', persistido: 100, acumulador: 999 }),
          expect.objectContaining({ campo: 'numeroVentas', persistido: 1, acumulador: 9 }),
        ]),
      );
    });
  });

  describe('registrarMovimiento y listarMovimientos', () => {
    it('debe validar uuid, tipo, monto y concepto', async () => {
      await expect(cajaService.registrarMovimiento(1, 1, 'inv', 'INGRESO', 'c', 10)).rejects.toMatchObject({
        status: 400,
      });
      await expect(
        cajaService.registrarMovimiento(1, 1, '11111111-1111-4111-8111-111111111111', 'OTRO', 'c', 10),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        cajaService.registrarMovimiento(1, 1, '11111111-1111-4111-8111-111111111111', 'INGRESO', 'c', 0),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        cajaService.registrarMovimiento(1, 1, '11111111-1111-4111-8111-111111111111', 'INGRESO', '', 10),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('debe rechazar si no hay caja abierta', async () => {
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(null);

      await expect(
        cajaService.registrarMovimiento(1, 1, '11111111-1111-4111-8111-111111111111', 'INGRESO', 'Cambio', 100),
      ).rejects.toMatchObject({ status: 409, message: 'No tienes una caja abierta.' });
    });

    it('debe crear un nuevo movimiento y listar movimientos', async () => {
      jest.spyOn(cajaRepository, 'getSesionAbierta').mockResolvedValue(dummySesion);
      jest.spyOn(cajaRepository, 'registrarMovimiento').mockResolvedValue({
        idMovimientoCaja: 20,
        uuidMovimientoCaja: '11111111-1111-4111-8111-111111111111',
        idSesionCaja: 1,
        idEmp: 1,
        tipoMovimiento: 'RETIRO',
        monto: 15,
        concepto: 'Retiro',
        fechaHora: new Date().toISOString(),
      } as any);

      const nuevo = await cajaService.registrarMovimiento(
        1,
        1,
        '11111111-1111-4111-8111-111111111111',
        'RETIRO',
        'Retiro',
        15,
      );
      expect(nuevo.idMovimientoCaja).toBe(20);

      // Listar movimientos
      jest.spyOn(cajaRepository, 'listMovimientos').mockResolvedValue([{ idMovimientoCaja: 20, monto: 15 }] as any);
      const lista = await cajaService.listarMovimientos(1, 1);
      expect(lista.length).toBe(1);
    });
  });

  describe('historial y detalle con rol Administrador y Cajero', () => {
    it('historial con filtros de estado para admin y cajero', async () => {
      jest
        .spyOn(cajaRepository, 'listSesiones')
        .mockResolvedValue([dummySesion, { ...dummySesion, idEmp: 2, idSesionCaja: 2, estado: 'CERRADA' }] as any);

      // Cajero
      const resCaj = await cajaService.historial({ idEmp: 2, idSuc: 1, cargo: 'CAJERO' }, { estado: 'CERRADA' });
      expect(resCaj.length).toBe(1);

      // Admin
      const resAdmin = await cajaService.historial(
        { idEmp: 1, idSuc: 1, cargo: 'ADMINISTRADOR' },
        { estado: 'ABIERTA' },
      );
      expect(resAdmin.length).toBe(1);
    });

    it('detalle para Administrador y Cajero', async () => {
      jest.spyOn(cajaRepository, 'getSesionById').mockResolvedValue(dummySesion);
      jest.spyOn(cajaRepository, 'listMovimientos').mockResolvedValue([]);

      const detAdmin = await cajaService.detalle(1, { idEmp: 9, idSuc: 1, cargo: 'ADMINISTRADOR' } as any);
      expect(detAdmin?.id).toBeDefined();

      const detCaj = await cajaService.detalle(1, { idEmp: 1, idSuc: 1, cargo: 'CAJERO' });
      expect(detCaj?.id).toBeDefined();
    });
  });
});
