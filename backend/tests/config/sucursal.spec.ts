import { idSucursalSesion, normalizarIdSucursal, SUCURSAL_POR_DEFECTO } from '../../src/config/sucursal';

describe('config/sucursal (sucursal única tipada)', () => {
  it('valida IDs de sucursal positivos y usa el valor configurado por defecto', () => {
    expect(SUCURSAL_POR_DEFECTO).toBe(1);
    expect(normalizarIdSucursal(3)).toBe(3);
    expect(normalizarIdSucursal('12')).toBe(12);
    expect(normalizarIdSucursal(0)).toBeNull();
    expect(normalizarIdSucursal(-2)).toBeNull();
    expect(normalizarIdSucursal('abc')).toBeNull();
    expect(normalizarIdSucursal(1.5)).toBeNull();
    expect(idSucursalSesion(undefined)).toBe(SUCURSAL_POR_DEFECTO);
    expect(idSucursalSesion('invalida')).toBe(SUCURSAL_POR_DEFECTO);
    expect(idSucursalSesion(4)).toBe(4);
  });
});
