import { fiadoRepository } from '../../src/db/repositories/fiado.repository';
import { clienteRepository, type ClienteRegistroEntity } from '../../src/db/repositories/cliente.repository';

describe('FiadoRepository.crearClienteRapido', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('delega la creación en el repositorio unificado de clientes', async () => {
    const creado: ClienteRegistroEntity = {
      idCliente: 40,
      nombreCliente: 'Martha',
      apellidoPatCliente: 'González',
      apellidoMatCliente: null,
      correoCliente: 'martha@ejemplo.com',
      telefono: '7771234567',
      direccion: 'Av. Reforma 123',
      notas: null,
      saldoDeudor: 100,
      limiteCredito: 500,
      ultimoCargo: '2026-12-19T10:00:00.000Z',
      ultimoAbono: null,
      estadoCliente: true,
      fechaRegistro: '2026-12-19T10:00:00.000Z',
      googleSub: null,
      ultimoAcceso: null,
      fotoPerfil: null,
    };
    const crearSpy = jest.spyOn(clienteRepository, 'crearCliente').mockResolvedValue(creado);

    const data = {
      nombreCliente: 'Martha',
      apellidoPatCliente: 'González',
      apellidoMatCliente: undefined,
      telefono: '7771234567',
      correoCliente: 'martha@ejemplo.com',
      limiteCredito: 500,
      deudaInicial: 100,
      direccion: 'Av. Reforma 123',
      notas: undefined,
      idSuc: 1,
      idEmp: 5,
      empleadoNombre: 'Paty Sánchez',
    };

    const resultado = await fiadoRepository.crearClienteRapido(data);

    expect(crearSpy).toHaveBeenCalledWith({
      nombreCliente: data.nombreCliente,
      apellidoPatCliente: data.apellidoPatCliente,
      apellidoMatCliente: data.apellidoMatCliente,
      telefono: data.telefono,
      correoCliente: data.correoCliente,
      limiteCredito: data.limiteCredito,
      deudaInicial: data.deudaInicial,
      direccion: data.direccion,
      notas: data.notas,
      idSuc: data.idSuc,
      idEmp: data.idEmp,
      empleadoNombre: data.empleadoNombre,
    });
    expect(resultado).toBe(creado);
  });
});
