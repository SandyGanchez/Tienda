import { Request, Response } from 'express';
import { clientesController } from '../../../src/modules/clientes/clientes.controller';
import { clientesService } from '../../../src/modules/clientes/clientes.service';

describe('ClientesController', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = { params: {}, body: {}, query: {}, empleado: undefined };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('listar transforma filtros de consulta y responde la lista', async () => {
    mockReq.query = { q: ' martha ', estado: 'activos', deuda: 'con-deuda' };
    const spy = jest.spyOn(clientesService, 'listar').mockResolvedValue([{ id: 'c1' } as any]);

    await clientesController.listar(mockReq as Request, mockRes as Response);

    expect(spy).toHaveBeenCalledWith({ q: 'martha', estado: 'activos', deuda: 'con-deuda' });
    expect(mockRes.json).toHaveBeenCalledWith([{ id: 'c1' }]);
  });

  it('listar usa filtros por defecto cuando la query es inválida o está vacía', async () => {
    mockReq.query = { estado: 'otro', deuda: 'otra' };
    const spy = jest.spyOn(clientesService, 'listar').mockResolvedValue([]);

    await clientesController.listar(mockReq as Request, mockRes as Response);

    expect(spy).toHaveBeenCalledWith({ q: null, estado: 'todos', deuda: 'todas' });
  });

  it('obtener valida id y responde el cliente', async () => {
    mockReq.params = { id: 'invalido' };
    await clientesController.obtener(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.params = { id: '1' };
    const spy = jest.spyOn(clientesService, 'obtener').mockResolvedValue({ id: 'c1' } as any);
    await clientesController.obtener(mockReq as Request, mockRes as Response);
    expect(spy).toHaveBeenCalledWith(1);
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'c1' });
  });

  it('crear usa el empleado autenticado como actor y responde 201', async () => {
    mockReq.empleado = { idEmp: 7, idSuc: 2, nombre: 'Paty' } as any;
    mockReq.body = { nombreCliente: 'Martha', telefono: '7771234567' };
    const spy = jest.spyOn(clientesService, 'crear').mockResolvedValue({ id: 'c1' } as any);

    await clientesController.crear(mockReq as Request, mockRes as Response);

    expect(spy).toHaveBeenCalledWith(
      { idEmp: 7, idSuc: 2, nombre: 'Paty' },
      { nombreCliente: 'Martha', telefono: '7771234567' },
    );
    expect(mockRes.status).toHaveBeenCalledWith(201);
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'c1' });
  });

  it('actualizar valida id y delega al servicio', async () => {
    mockReq.params = { id: 'invalido' };
    await clientesController.actualizar(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.params = { id: '2' };
    mockReq.body = { nombreCliente: 'Martha', telefono: '7771234567' };
    const spy = jest.spyOn(clientesService, 'actualizar').mockResolvedValue({ id: 'c2' } as any);
    await clientesController.actualizar(mockReq as Request, mockRes as Response);

    expect(spy).toHaveBeenCalledWith(2, mockReq.body);
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'c2' });
  });

  it('cambiarEstado valida id, estado booleano y delega al servicio', async () => {
    mockReq.params = { id: 'invalido' };
    await clientesController.cambiarEstado(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.params = { id: '3' };
    mockReq.body = { estado: 'no' };
    (mockRes.status as jest.Mock).mockClear();
    await clientesController.cambiarEstado(mockReq as Request, mockRes as Response);
    expect(mockRes.status).toHaveBeenCalledWith(400);

    mockReq.body = { estado: false };
    const spy = jest.spyOn(clientesService, 'cambiarEstado').mockResolvedValue({ id: 'c3', estado: false } as any);
    await clientesController.cambiarEstado(mockReq as Request, mockRes as Response);
    expect(spy).toHaveBeenCalledWith(3, false);
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'c3', estado: false });
  });
});
