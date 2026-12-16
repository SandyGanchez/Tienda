/**
 * Política centralizada de dinero.
 *
 * Reglas:
 * - Todo cálculo monetario se realiza en centavos enteros (tipo Centavos).
 * - Solo se convierte a unidades monetarias en la frontera de persistencia/API
 *   mediante deCentavos().
 * - Redondeo simétrico "mitad fuera de cero" con mitigación de error binario
 *   (toFixed(6)) para evitar que 1.005 se redondee a 100 en lugar de 101 centavos.
 */
export type Centavos = number;

export const CENTAVOS_POR_UNIDAD = 100;

export function redondear(valor: number, decimales = 0): number {
  if (!Number.isFinite(valor)) {
    throw new RangeError('No se puede redondear un valor monetario no finito');
  }
  const factor = 10 ** decimales;
  const absoluto = Number((Math.abs(valor) * factor).toFixed(6));
  return (Math.sign(valor) * Math.round(absoluto)) / factor;
}

export function redondearCentavos(valor: number): Centavos {
  return redondear(valor, 0);
}

/**
 * Convierte un monto en unidades (número o string) a centavos enteros.
 * Devuelve null si el valor está vacío o no es un número finito.
 */
export function aCentavos(valor: unknown): Centavos | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'string' && valor.trim() === '') return null;
  if (typeof valor !== 'number' && typeof valor !== 'string') return null;
  const numero = typeof valor === 'string' ? Number(valor.trim()) : valor;
  if (!Number.isFinite(numero)) return null;
  const escalado = Number((Math.abs(numero) * CENTAVOS_POR_UNIDAD).toFixed(6));
  return Math.sign(numero) * Math.round(escalado);
}

export function deCentavos(centavos: Centavos): number {
  return redondear(redondearCentavos(centavos) / CENTAVOS_POR_UNIDAD, 2);
}

export function sumarCentavos(...montos: Centavos[]): Centavos {
  return montos.reduce((acumulado, monto) => acumulado + redondearCentavos(monto), 0);
}

export function multiplicarCentavos(precioUnitarioCentavos: Centavos, cantidad: number): Centavos {
  return redondearCentavos(precioUnitarioCentavos * cantidad);
}

export function porcentajeMargen(gananciaCentavos: Centavos, totalCentavos: Centavos): number {
  if (totalCentavos <= 0) return 0;
  return redondear((gananciaCentavos / totalCentavos) * 100, 1);
}

export function calcularGananciaCentavos(totalCentavos: Centavos, costoTotalCentavos: Centavos): Centavos {
  return redondearCentavos(totalCentavos - costoTotalCentavos);
}
