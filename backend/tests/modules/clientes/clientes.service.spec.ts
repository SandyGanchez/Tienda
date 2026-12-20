import { clientesService } from '../../../src/modules/clientes/clientes.service';
import { clienteRepository, type ClienteRegistroEntity } from '../../../src/db/repositories/cliente.repository';
import { encodeId } from '../../../src/utils/formatters';

const dummyActor = { idEmp: 5, idSuc: 1, nombre: 'Paty Sánchez' };

function clienteBase(overrides: Partial<ClienteRegistroEntity> = {}): ClienteRegistroEntity {
  return {
    idCliente: 10,
    nombreCliente: 'Martha',
    apellidoPatCliente: 'González',
    apellidoMatCliente: 'Ruiz',
    correoCliente: 'martha@ejemplo.com',
    telefono: '7771234567',
    direccion: 'Av. Reforma 123',
    notas: 'Vecina de siempre',
    saldoDeudor: 820,
    limiteCredito: 1500,
    ultimoCargo: '2026-12-16T10:00:00.000Z',
    ultimoAbono: null,
    estadoCliente: true,
    fechaRegistro: '2026-01-10T10:00:00.000Z',
    googleSub: null,
    ultimoAcceso: null,
    fotoPerfil: null,
    ...overrides,
  };
}

describe('ClientesService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('listar', () => {
    it('mapea clientes, oculta correos placeholder y detecta cuentas de app', async () => {
      jest.spyOn(clienteRepository, 'listarClientes').mockResolvedValue([
        clienteBase(),
        clienteBase({
          idCliente: 11,
          nombreCliente: 'Pedro',
          apellidoPatCliente: 'Ramírez',
          apellidoMatCliente: null,
          correoCliente: 'vecino_11@tienda.local',
          saldoDeudor: 0,
          estadoCliente: false,
          googleSub: null,
        }),
        clienteBase({
          idCliente: 12,
          nombreCliente: 'Ana',
          apellidoPatCliente: 'López',
          apellidoMatCliente: null,
          correoCliente: 'ana@gmail.com',
          googleSub: 'google-sub-123',
          ultimoAcceso: '2026-12-18T08:00:00.000Z',
        }),
      ]);

      const clientes = await clientesService.listar();

      expect(clientes).toHaveLength(3);
      expect(clientes[0]).toMatchObject({
        id: encodeId(10),
        nombreCompleto: 'Martha González Ruiz',
        correo: 'martha@ejemplo.com',
        telefono: '7771234567',
        saldoDeudor: 820,
        limiteCredito: 1500,
        estado: true,
        esClienteApp: false,
      });
      expect(clientes[1]).toMatchObject({
        id: encodeId(11),
        nombreCompleto: 'Pedro Ramírez',
        correo: null,
        saldoDeudor: 0,
        estado: false,
        esClienteApp: false,
      });
      expect(clientes[2]).toMatchObject({
        id: encodeId(12),
        correo: 'ana@gmail.com',
        esClienteApp: true,
      });
    });

    it('filtra por búsqueda sin acentos, estado y deuda', async () => {
      jest.spyOn(clienteRepository, 'listarClientes').mockResolvedValue([
        clienteBase(),
        clienteBase({
          idCliente: 11,
          nombreCliente: 'Pedro',
          apellidoPatCliente: 'Ramírez',
          apellidoMatCliente: null,
          telefono: '7779876543',
          correoCliente: 'pedro@ejemplo.com',
          saldoDeudor: 0,
          estadoCliente: false,
        }),
        clienteBase({
          idCliente: 12,
          nombreCliente: 'Carmen',
          apellidoPatCliente: 'Hernández',
          apellidoMatCliente: null,
          telefono: '5551112233',
          correoCliente: 'carmen@ejemplo.com',
          saldoDeudor: 120,
          estadoCliente: true,
        }),
      ]);

      expect((await clientesService.listar({ q: 'gonzalez ruiz' })).map((c) => c.nombre)).toEqual(['Martha']);
      expect((await clientesService.listar({ q: 'gonzalez' })).map((c) => c.nombre)).toEqual(['Martha']);
      expect((await clientesService.listar({ q: '777987' })).map((c) => c.nombre)).toEqual(['Pedro']);
      expect((await clientesService.listar({ estado: 'inactivos' })).map((c) => c.nombre)).toEqual(['Pedro']);
      expect((await clientesService.listar({ deuda: 'con-deuda' })).map((c) => c.nombre)).toEqual(['Martha', 'Carmen']);
      expect((await clientesService.listar({ estado: 'activos', deuda: 'sin-deuda' })).map((c) => c.nombre)).toEqual(
        [],
      );
    });
  });

  describe('obtener', () => {
    it('rechaza id inválido, cliente inexistente y retorna el cliente encontrado', async () => {
      await expect(clientesService.obtener('no-es-id')).rejects.toMatchObject({ status: 400 });

      jest.spyOn(clienteRepository, 'obtenerClientePorId').mockResolvedValueOnce(null);
      await expect(clientesService.obtener(999)).rejects.toMatchObject({ status: 404 });

      jest.spyOn(clienteRepository, 'obtenerClientePorId').mockResolvedValueOnce(clienteBase());
      const cliente = await clientesService.obtener(10);
      expect(cliente.id).toBe(encodeId(10));
      expect(cliente.nombreCompleto).toBe('Martha González Ruiz');
    });
  });

  describe('crear', () => {
    it('valida campos obligatorios y formatos', async () => {
      await expect(clientesService.crear(dummyActor, {})).rejects.toMatchObject({ status: 400 });
      await expect(clientesService.crear(dummyActor, { nombreCliente: 'Ana', telefono: '123' })).rejects.toMatchObject({
        status: 400,
      });
      await expect(
        clientesService.crear(dummyActor, {
          nombreCliente: 'Ana',
          telefono: '7771234567',
          correoCliente: 'no-es-correo',
        }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        clientesService.crear(dummyActor, {
          nombreCliente: 'Ana',
          telefono: '7771234567',
          correoCliente: 'vecino_1@tienda.local',
        }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        clientesService.crear(dummyActor, {
          nombreCliente: 'Ana',
          telefono: '7771234567',
          limiteCredito: -10,
        }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        clientesService.crear(dummyActor, {
          nombreCliente: 'Ana',
          telefono: '7771234567',
          deudaInicial: -1,
        }),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('crea el cliente normalizado con datos del actor', async () => {
      const crearSpy = jest.spyOn(clienteRepository, 'crearCliente').mockResolvedValue(clienteBase({ idCliente: 25 }));

      const creado = await clientesService.crear(dummyActor, {
        nombreCliente: '  Martha  ',
        apellidoPatCliente: ' González ',
        apellidoMatCliente: ' Ruiz ',
        telefono: '777 123 4567',
        correoCliente: ' MARTHA@Ejemplo.com ',
        limiteCredito: '1500',
        deudaInicial: '820.50',
        direccion: ' Av. Reforma 123 ',
        notas: ' Vecina ',
      });

      expect(crearSpy).toHaveBeenCalledWith({
        nombreCliente: 'Martha',
        apellidoPatCliente: 'González',
        apellidoMatCliente: 'Ruiz',
        telefono: '7771234567',
        correoCliente: 'martha@ejemplo.com',
        limiteCredito: 1500,
        direccion: 'Av. Reforma 123',
        notas: 'Vecina',
        deudaInicial: 820.5,
        idSuc: 1,
        idEmp: 5,
        empleadoNombre: 'Paty Sánchez',
      });
      expect(creado.id).toBe(encodeId(25));
      expect(creado.saldoDeudor).toBe(820);
    });
  });

  describe('actualizar', () => {
    it('valida id, datos y cliente inexistente', async () => {
      await expect(clientesService.actualizar('invalido', {})).rejects.toMatchObject({ status: 400 });
      await expect(clientesService.actualizar(10, { nombreCliente: '', telefono: '7771234567' })).rejects.toMatchObject(
        {
          status: 400,
        },
      );

      jest.spyOn(clienteRepository, 'actualizarCliente').mockResolvedValueOnce(null);
      await expect(
        clientesService.actualizar(999, { nombreCliente: 'Martha', telefono: '7771234567' }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('actualiza el cliente sin permitir modificar la deuda desde este endpoint', async () => {
      const actualizarSpy = jest
        .spyOn(clienteRepository, 'actualizarCliente')
        .mockResolvedValue(clienteBase({ nombreCliente: 'Martha Elena', limiteCredito: 2000 }));

      const actualizado = await clientesService.actualizar(10, {
        nombreCliente: ' Martha Elena ',
        apellidoPatCliente: 'González',
        telefono: '7771234567',
        correoCliente: '',
        limiteCredito: 2000,
        deudaInicial: 9999,
      });

      expect(actualizarSpy).toHaveBeenCalledWith(10, {
        nombreCliente: 'Martha Elena',
        apellidoPatCliente: 'González',
        apellidoMatCliente: null,
        telefono: '7771234567',
        correoCliente: null,
        limiteCredito: 2000,
        direccion: null,
        notas: null,
      });
      expect(actualizado.nombre).toBe('Martha Elena');
      expect(actualizado.limiteCredito).toBe(2000);
    });
  });

  describe('cambiarEstado', () => {
    it('valida id, estado y existencia', async () => {
      await expect(clientesService.cambiarEstado('invalido', true)).rejects.toMatchObject({ status: 400 });
      await expect(clientesService.cambiarEstado(10, 'si' as any)).rejects.toMatchObject({ status: 400 });

      jest.spyOn(clienteRepository, 'cambiarEstadoCliente').mockResolvedValueOnce(null);
      await expect(clientesService.cambiarEstado(999, false)).rejects.toMatchObject({ status: 404 });
    });

    it('desactiva el cliente y retorna el DTO actualizado', async () => {
      jest.spyOn(clienteRepository, 'cambiarEstadoCliente').mockResolvedValue(clienteBase({ estadoCliente: false }));

      const cliente = await clientesService.cambiarEstado(10, false);
      expect(cliente.estado).toBe(false);
      expect(cliente.id).toBe(encodeId(10));
    });
  });
});
