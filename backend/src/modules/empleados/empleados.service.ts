import { hashPassword } from '../../utils/security';
import { toEmpleadoDto, type EmpleadoDto } from '../../dtos/usuario.dto';
import { idValido, texto, textoNullable, errorFuncional } from '../../utils/formatters';
import { empleadoRepository, IEmpleadoRepository } from '../../db/repositories/empleado.repository';
import { catalogoRepository, ICatalogoRepository } from '../../db/repositories/catalogo.repository';
import { SUCURSAL_POR_DEFECTO } from '../../config/sucursal';
import { esRol, type Rol } from '../../shared/roles';

export interface IEmpleadosService {
  listar(): Promise<Array<EmpleadoDto | null>>;
  crear(body: Record<string, unknown>): Promise<EmpleadoDto | null>;
  actualizar(idEmp: number, body: Record<string, unknown>): Promise<EmpleadoDto | null>;
  cambiarEstado(idEmp: number, idEmpSesion: number, estado: boolean): Promise<EmpleadoDto | null>;
}

export class EmpleadosService implements IEmpleadosService {
  constructor(
    private empleadoRepo: IEmpleadoRepository = empleadoRepository,
    private catalogoRepo: ICatalogoRepository = catalogoRepository,
  ) {}

  private async resolverRolDesdeCargo(idCargoInput: unknown): Promise<{ idCargo: number; rol: Rol }> {
    const idCargo = idValido(idCargoInput);
    if (!idCargo) {
      throw errorFuncional('El cargo seleccionado no es válido', 400);
    }
    const cargos = await this.catalogoRepo.listCargos(SUCURSAL_POR_DEFECTO);
    const cargo = cargos.find((c) => c.idCargo === idCargo);
    if (!cargo) {
      throw errorFuncional('El cargo seleccionado no existe', 400);
    }
    const rol = cargo.nombreCargo.trim().toUpperCase();
    if (!esRol(rol)) {
      throw errorFuncional('El cargo seleccionado no tiene un rol autorizado', 400);
    }
    return { idCargo, rol };
  }

  async listar(): Promise<Array<EmpleadoDto | null>> {
    const empleados = await this.empleadoRepo.listEmpleados(SUCURSAL_POR_DEFECTO);
    return empleados.map(toEmpleadoDto);
  }

  async crear(body: Record<string, unknown>): Promise<EmpleadoDto | null> {
    const correo = texto(body.correo).toLowerCase();
    const nombre = texto(body.nombre);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!nombre || !correo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || !idValido(body.idCargo)) {
      throw errorFuncional('Nombre, correo y cargo válidos son obligatorios', 400);
    }
    if (password && password.length < 8) {
      throw errorFuncional('La contraseña debe tener al menos 8 caracteres', 400);
    }

    const { idCargo, rol } = await this.resolverRolDesdeCargo(body.idCargo);
    const hash = password ? await hashPassword(password) : null;
    const nuevo = await this.empleadoRepo.createEmpleado({
      idSuc: SUCURSAL_POR_DEFECTO,
      idCargo,
      nombreEmp: nombre,
      apellidoPatEmp: textoNullable(body.apellidoPat) || '',
      apellidoMatEmp: textoNullable(body.apellidoMat) || '',
      correoEmp: correo,
      contrasenaHash: hash || '',
      estadoEmp: true,
      cargo: rol,
      cargoNombre: rol,
      nombreSuc: 'Doña paty',
      telefono: textoNullable(body.telefono) || undefined,
      fotoPerfil: textoNullable(body.fotoPerfil) || undefined,
    });
    return toEmpleadoDto(nuevo);
  }

  async actualizar(idEmp: number, body: Record<string, unknown>): Promise<EmpleadoDto | null> {
    const correo = texto(body.correo).toLowerCase();
    const nombre = texto(body.nombre);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!idEmp || !nombre || !correo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || !idValido(body.idCargo)) {
      throw errorFuncional('Los datos del empleado no son válidos', 400);
    }
    if (password && password.length < 8) {
      throw errorFuncional('La contraseña debe tener al menos 8 caracteres', 400);
    }

    const { idCargo, rol } = await this.resolverRolDesdeCargo(body.idCargo);
    const dataUpdate: {
      nombreEmp: string;
      apellidoPatEmp: string;
      apellidoMatEmp: string;
      correoEmp: string;
      cargo: Rol;
      cargoNombre: Rol;
      idCargo: number;
      telefono?: string;
      fotoPerfil?: string;
      contrasenaHash?: string;
    } = {
      nombreEmp: nombre,
      apellidoPatEmp: textoNullable(body.apellidoPat) || '',
      apellidoMatEmp: textoNullable(body.apellidoMat) || '',
      correoEmp: correo,
      cargo: rol,
      cargoNombre: rol,
      idCargo,
      telefono: textoNullable(body.telefono) || undefined,
      fotoPerfil: textoNullable(body.fotoPerfil) || undefined,
    };
    if (password) {
      dataUpdate.contrasenaHash = await hashPassword(password);
    }
    const actualizado = await this.empleadoRepo.updateEmpleado(idEmp, dataUpdate);
    if (!actualizado) throw errorFuncional('Empleado no encontrado', 404);
    return toEmpleadoDto(actualizado);
  }

  async cambiarEstado(idEmp: number, idEmpSesion: number, estado: boolean): Promise<EmpleadoDto | null> {
    if (idEmp === idEmpSesion && !estado) {
      throw errorFuncional('No puedes desactivar tu propia sesión', 400);
    }

    const actualizado = await this.empleadoRepo.updateEmpleado(idEmp, { estadoEmp: estado });
    if (!actualizado) throw errorFuncional('Empleado no encontrado', 404);
    return toEmpleadoDto(actualizado);
  }
}

export const empleadosService = new EmpleadosService();
