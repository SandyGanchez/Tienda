import { texto, errorFuncional } from '../../utils/formatters';
import {
  normalizarConfiguracionTransferencia,
  type ConfiguracionTransferenciaNormalizada,
} from '../../dtos/pedido.dto';
import { configuracionRepository, IConfiguracionRepository } from '../../db/repositories/configuracion.repository';
import { SUCURSAL_POR_DEFECTO } from '../../config/sucursal';

function booleanoEstricto(value: unknown): boolean | null {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  return null;
}

export interface ValidacionConfiguracion {
  error?: string;
  valores?: {
    banco: string;
    titular: string;
    clabe: string | null;
    numeroCuenta: string | null;
    instrucciones: string | null;
    activo: boolean;
  };
}

export function validarConfiguracionTransferencia(body: Record<string, unknown>): ValidacionConfiguracion {
  const activo = booleanoEstricto(body.activo);
  const banco = texto(body.banco);
  const titular = texto(body.titular);
  const clabe = texto(body.clabe);
  const numeroCuenta = texto(body.numeroCuenta);
  const instrucciones = texto(body.instrucciones);

  if (activo === null) return { error: 'El estado de transferencias no es válido.' };
  if (banco.length > 100) return { error: 'El banco no puede superar 100 caracteres.' };
  if (titular.length > 150) return { error: 'El titular no puede superar 150 caracteres.' };
  if (clabe && !/^\d{18}$/.test(clabe)) return { error: 'La CLABE debe contener exactamente 18 dígitos.' };
  if (numeroCuenta.length > 50) return { error: 'El número de cuenta no puede superar 50 caracteres.' };
  if (instrucciones.length > 1000) return { error: 'Las instrucciones no pueden superar 1000 caracteres.' };
  if (activo && (!banco || !titular)) return { error: 'Banco y titular son obligatorios al habilitar transferencias.' };
  if (activo && !clabe && !numeroCuenta) return { error: 'Configura una CLABE o un número de cuenta.' };

  return {
    valores: {
      banco,
      titular,
      clabe: clabe || null,
      numeroCuenta: numeroCuenta || null,
      instrucciones: instrucciones || null,
      activo,
    },
  };
}

export interface IConfiguracionService {
  obtenerAdmin(idSuc: number): Promise<ConfiguracionTransferenciaNormalizada | null>;
  actualizarAdmin(idSuc: number, body: Record<string, unknown>): Promise<ConfiguracionTransferenciaNormalizada | null>;
  obtenerCliente(): Promise<ConfiguracionTransferenciaNormalizada | null>;
}

export class ConfiguracionService implements IConfiguracionService {
  constructor(private repo: IConfiguracionRepository = configuracionRepository) {}

  async obtenerAdmin(idSuc: number): Promise<ConfiguracionTransferenciaNormalizada | null> {
    const conf = await this.repo.getConfiguracion(idSuc);
    return normalizarConfiguracionTransferencia(conf, true);
  }

  async actualizarAdmin(
    idSuc: number,
    body: Record<string, unknown>,
  ): Promise<ConfiguracionTransferenciaNormalizada | null> {
    const validacion = validarConfiguracionTransferencia(body || {});
    if (validacion.error) {
      throw errorFuncional(validacion.error, 400);
    }
    const datos = validacion.valores!;
    const conf = await this.repo.updateConfiguracion(idSuc, datos);
    return normalizarConfiguracionTransferencia(conf, true);
  }

  async obtenerCliente(): Promise<ConfiguracionTransferenciaNormalizada | null> {
    const conf = await this.repo.getConfiguracion(SUCURSAL_POR_DEFECTO);
    return normalizarConfiguracionTransferencia(conf);
  }
}

export const configuracionService = new ConfiguracionService();
