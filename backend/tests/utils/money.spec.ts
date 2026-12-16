import {
  aCentavos,
  calcularGananciaCentavos,
  deCentavos,
  multiplicarCentavos,
  porcentajeMargen,
  redondear,
  redondearCentavos,
  sumarCentavos,
} from '../../src/utils/money';

describe('money.ts (política centralizada en centavos)', () => {
  describe('aCentavos', () => {
    it('convierte números y strings a centavos enteros', () => {
      expect(aCentavos(18)).toBe(1800);
      expect(aCentavos('15.50')).toBe(1550);
      expect(aCentavos(0)).toBe(0);
      expect(aCentavos(-12.34)).toBe(-1234);
    });

    it('aplica redondeo simétrico mitad fuera de cero mitigando error binario', () => {
      expect(aCentavos(1.005)).toBe(101);
      expect(aCentavos(2.675)).toBe(268);
      expect(aCentavos(-1.005)).toBe(-101);
      expect(aCentavos(10.004)).toBe(1000);
      expect(aCentavos(10.006)).toBe(1001);
    });

    it('devuelve null para valores vacíos o no finitos', () => {
      expect(aCentavos(null)).toBeNull();
      expect(aCentavos(undefined)).toBeNull();
      expect(aCentavos('')).toBeNull();
      expect(aCentavos('   ')).toBeNull();
      expect(aCentavos('abc')).toBeNull();
      expect(aCentavos(Number.NaN)).toBeNull();
      expect(aCentavos(Number.POSITIVE_INFINITY)).toBeNull();
      expect(aCentavos({})).toBeNull();
    });
  });

  describe('operaciones en centavos', () => {
    it('deCentavos convierte a unidades con dos decimales', () => {
      expect(deCentavos(101)).toBe(1.01);
      expect(deCentavos(268)).toBe(2.68);
      expect(deCentavos(-101)).toBe(-1.01);
      expect(deCentavos(0)).toBe(0);
    });

    it('redondear y redondearCentavos son consistentes y rechazan valores no finitos', () => {
      expect(redondear(12.345, 2)).toBe(12.35);
      expect(redondearCentavos(100.5)).toBe(101);
      expect(redondearCentavos(-100.5)).toBe(-101);
      expect(() => redondear(Number.NaN, 2)).toThrow(RangeError);
    });

    it('sumarCentavos y multiplicarCentavos suman sin acumular deriva flotante', () => {
      expect(sumarCentavos(10, 20, 30)).toBe(60);
      expect(sumarCentavos(1005, 2675)).toBe(3680);
      expect(multiplicarCentavos(1999, 3)).toBe(5997);
      expect(multiplicarCentavos(333, 3)).toBe(999);
    });

    it('calcula ganancia y margen porcentual con redondeo centralizado', () => {
      expect(calcularGananciaCentavos(1800, 1100)).toBe(700);
      expect(porcentajeMargen(700, 1800)).toBe(38.9);
      expect(porcentajeMargen(100, 0)).toBe(0);
      expect(porcentajeMargen(-100, 1000)).toBe(-10);
    });
  });
});
