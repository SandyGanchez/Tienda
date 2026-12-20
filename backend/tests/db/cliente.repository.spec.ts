import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient } from '../../src/db/dynamo.client';
import { ClienteRepository, type ClienteRegistroEntity } from '../../src/db/repositories/cliente.repository';

function clienteBase(overrides: Partial<ClienteRegistroEntity> = {}): ClienteRegistroEntity {
  return {
    idCliente: 10,
    nombreCliente: 'Martha',
    apellidoPatCliente: 'González',
    apellidoMatCliente: 'Ruiz',
    correoCliente: 'martha@ejemplo.com',
    telefono: '7771234567',
    direccion: 'Av. Reforma 123',
    notas: 'Vecina',
    saldoDeudor: 820,
    limiteCredito: 1500,
    estadoCliente: true,
    fechaRegistro: '2026-01-10T10:00:00.000Z',
    ultimoAcceso: null,
    googleSub: null,
    fotoPerfil: null,
    ...overrides,
  };
}

describe('ClienteRepository', () => {
  let repo: ClienteRepository;

  beforeEach(() => {
    repo = new ClienteRepository('tabla-test');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('listarClientes consulta GSI1 CLIENTES y ordena alfabéticamente', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({
      Items: [
        clienteBase({ idCliente: 2, nombreCliente: 'Zoé', apellidoPatCliente: 'Ávila', apellidoMatCliente: null }),
        clienteBase({ idCliente: 1, nombreCliente: 'Ana', apellidoPatCliente: 'Bravo', apellidoMatCliente: null }),
      ],
    });

    const clientes = await repo.listarClientes();

    expect(clientes.map((c) => c.nombreCliente)).toEqual(['Ana', 'Zoé']);
    const input = (sendSpy.mock.calls[0][0] as QueryCommand).input;
    expect(input.TableName).toBe('tabla-test');
    expect(input.IndexName).toBe('GSI1');
    expect(input.KeyConditionExpression).toBe('GSI1PK = :pk');
    expect(input.ExpressionAttributeValues).toEqual({ ':pk': 'CLIENTES' });
  });

  it('obtenerClientePorId obtiene la clave CLI#<id>/PROFILE con lectura consistente', async () => {
    const sendSpy = jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({ Item: clienteBase() });

    const cliente = await repo.obtenerClientePorId(10);

    expect(cliente?.idCliente).toBe(10);
    const input = (sendSpy.mock.calls[0][0] as GetCommand).input;
    expect(input.Key).toEqual({ PK: 'CLI#10', SK: 'PROFILE' });
    expect(input.ConsistentRead).toBe(true);
  });

  it('crearCliente crea cliente, índice único de correo y movimiento de deuda inicial', async () => {
    let transactInput: any = null;
    jest.spyOn(docClient as any, 'send').mockImplementation(async (cmd: any) => {
      if (cmd instanceof UpdateCommand) {
        if (cmd.input.Key?.SK === 'cliente') return { Attributes: { currentId: 25 } };
        if (cmd.input.Key?.SK === 'movimientoCuenta') return { Attributes: { currentId: 7 } };
      }
      if (cmd instanceof TransactWriteCommand) {
        transactInput = cmd.input;
        return {};
      }
      return {};
    });

    const cliente = await repo.crearCliente({
      nombreCliente: ' Martha ',
      apellidoPatCliente: ' González ',
      apellidoMatCliente: ' Ruiz ',
      telefono: '777 123 4567',
      correoCliente: ' MARTHA@Ejemplo.COM ',
      limiteCredito: 1500,
      deudaInicial: 150,
      direccion: ' Av. Reforma 123 ',
      notas: ' Vecina ',
      idSuc: 1,
      idEmp: 5,
      empleadoNombre: 'Paty Sánchez',
    });

    expect(cliente).toMatchObject({
      idCliente: 25,
      nombreCliente: 'Martha',
      apellidoPatCliente: 'González',
      apellidoMatCliente: 'Ruiz',
      correoCliente: 'martha@ejemplo.com',
      telefono: '7771234567',
      saldoDeudor: 150,
      limiteCredito: 1500,
      estadoCliente: true,
      direccion: 'Av. Reforma 123',
      notas: 'Vecina',
    });
    expect(cliente.fechaRegistro).toBeTruthy();

    const items = transactInput.TransactItems;
    expect(items).toHaveLength(3);
    expect(items[0].Put.Item).toMatchObject({
      PK: 'CLI#25',
      SK: 'PROFILE',
      GSI1PK: 'CLIENTES',
      GSI1SK: 'Martha González Ruiz',
      GSI2PK: 'EMAIL#martha@ejemplo.com',
      GSI2SK: 'CLI#25',
      idCliente: 25,
      saldoDeudor: 150,
      estadoCliente: true,
    });
    expect(items[0].Put.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(items[1].Put.Item).toEqual({
      PK: 'UNIQUE_EMAIL#martha@ejemplo.com',
      SK: 'EMAIL',
      tipo: 'CLIENTE',
      idCliente: 25,
    });
    expect(items[1].Put.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(items[2].Put.Item).toMatchObject({
      PK: 'CLI#25',
      SK: 'MOV_CUENTA#7',
      GSI1PK: 'SUC#1#FIADOS',
      idCliente: 25,
      idSuc: 1,
      idEmp: 5,
      empleadoNombre: 'Paty Sánchez',
      tipo: 'CARGO',
      monto: 150,
      saldoAnterior: 0,
      saldoNuevo: 150,
      concepto: 'Saldo inicial / Deuda previa registrada',
    });
  });

  it('crearCliente sin correo real usa placeholder y GSI2 por teléfono sin índice único', async () => {
    let transactInput: any = null;
    jest.spyOn(docClient as any, 'send').mockImplementation(async (cmd: any) => {
      if (cmd instanceof UpdateCommand && cmd.input.Key?.SK === 'cliente') {
        return { Attributes: { currentId: 30 } };
      }
      if (cmd instanceof TransactWriteCommand) {
        transactInput = cmd.input;
        return {};
      }
      return {};
    });

    const cliente = await repo.crearCliente({
      nombreCliente: 'Pedro',
      telefono: '7779876543',
      correoCliente: '',
      idSuc: 1,
      idEmp: 5,
    });

    expect(cliente.correoCliente).toBe('vecino_30@tienda.local');
    expect(cliente.saldoDeudor).toBe(0);
    expect(transactInput.TransactItems).toHaveLength(1);
    expect(transactInput.TransactItems[0].Put.Item).toMatchObject({
      PK: 'CLI#30',
      GSI2PK: 'TEL#7779876543',
      GSI2SK: 'CLI#30',
    });
  });

  it('crearCliente traduce correo duplicado a 409', async () => {
    jest.spyOn(docClient as any, 'send').mockImplementation(async (cmd: any) => {
      if (cmd instanceof UpdateCommand && cmd.input.Key?.SK === 'cliente') {
        return { Attributes: { currentId: 31 } };
      }
      if (cmd instanceof TransactWriteCommand) {
        const error = new Error('Transaction canceled');
        error.name = 'TransactionCanceledException';
        throw error;
      }
      return {};
    });

    await expect(
      repo.crearCliente({
        nombreCliente: 'Ana',
        telefono: '7771234567',
        correoCliente: 'ana@ejemplo.com',
        idSuc: 1,
        idEmp: 5,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('actualizarCliente conserva saldos y actualiza índices y correo único', async () => {
    const existing = clienteBase({ correoCliente: 'anterior@ejemplo.com', saldoDeudor: 820 });
    let transactInput: any = null;
    jest.spyOn(docClient as any, 'send').mockImplementation(async (cmd: any) => {
      if (cmd instanceof GetCommand) return { Item: existing };
      if (cmd instanceof TransactWriteCommand) {
        transactInput = cmd.input;
        return {};
      }
      return {};
    });

    const actualizado = await repo.actualizarCliente(10, {
      nombreCliente: ' Martha Elena ',
      apellidoPatCliente: 'González',
      apellidoMatCliente: 'Ruiz',
      telefono: '777 123 4567',
      correoCliente: ' NUEVA@Ejemplo.com ',
      limiteCredito: 2000,
      direccion: 'Nueva dirección',
      notas: 'Nota actualizada',
    });

    expect(actualizado).toMatchObject({
      idCliente: 10,
      nombreCliente: 'Martha Elena',
      correoCliente: 'nueva@ejemplo.com',
      telefono: '7771234567',
      limiteCredito: 2000,
      saldoDeudor: 820,
      estadoCliente: true,
      direccion: 'Nueva dirección',
      notas: 'Nota actualizada',
    });

    const items = transactInput.TransactItems;
    expect(items).toHaveLength(3);
    expect(items[0].Put.Item).toMatchObject({
      PK: 'CLI#10',
      SK: 'PROFILE',
      GSI1PK: 'CLIENTES',
      GSI1SK: 'Martha Elena González Ruiz',
      GSI2PK: 'EMAIL#nueva@ejemplo.com',
      GSI2SK: 'CLI#10',
      saldoDeudor: 820,
    });
    expect(items[0].Put.ConditionExpression).toBe('attribute_exists(PK)');
    expect(items[1].Put.Item).toMatchObject({
      PK: 'UNIQUE_EMAIL#nueva@ejemplo.com',
      SK: 'EMAIL',
      tipo: 'CLIENTE',
      idCliente: 10,
    });
    expect(items[2].Delete.Key).toEqual({ PK: 'UNIQUE_EMAIL#anterior@ejemplo.com', SK: 'EMAIL' });
  });

  it('actualizarCliente retorna null si el cliente no existe', async () => {
    jest.spyOn(docClient as any, 'send').mockResolvedValueOnce({});
    const actualizado = await repo.actualizarCliente(999, {
      nombreCliente: 'Martha',
      telefono: '7771234567',
    });
    expect(actualizado).toBeNull();
  });

  it('cambiarEstadoCliente actualiza el estado y retorna el registro', async () => {
    const sendSpy = jest
      .spyOn(docClient as any, 'send')
      .mockResolvedValueOnce({ Attributes: clienteBase({ estadoCliente: false }) });

    const actualizado = await repo.cambiarEstadoCliente(10, false);

    expect(actualizado?.estadoCliente).toBe(false);
    const input = (sendSpy.mock.calls[0][0] as UpdateCommand).input;
    expect(input.Key).toEqual({ PK: 'CLI#10', SK: 'PROFILE' });
    expect(input.UpdateExpression).toContain('estadoCliente = :estado');
    expect(input.ExpressionAttributeValues).toMatchObject({ ':estado': false });
  });

  it('cambiarEstadoCliente retorna null si el cliente ya no existe', async () => {
    const error = new Error('Conditional check failed');
    error.name = 'ConditionalCheckFailedException';
    jest.spyOn(docClient as any, 'send').mockRejectedValueOnce(error);

    expect(await repo.cambiarEstadoCliente(999, false)).toBeNull();
  });
});
