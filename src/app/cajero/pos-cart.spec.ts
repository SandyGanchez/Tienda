import {
  agregarProductoAlCarrito,
  calcularCambioVenta,
  calcularCantidadArticulosVenta,
  calcularTotalVenta,
  decrementarItemEnCarrito,
  eliminarItemDelCarrito,
  incrementarItemEnCarrito,
} from './pos-cart';
import { ItemVenta, ProductoPos } from '../models/venta';

const producto: ProductoPos = {
  id: '1',
  nombre: 'Jugo de Naranja',
  precioVenta: 25,
  existencia: 2,
  codigoQR: 'QR-1',
  sku: 'SKU-1',
  imagen: null,
  tamano: '500 ml',
  presentacion: 'Botella',
  marca: 'Del Valle',
  categoria: 'Bebidas',
};

describe('pos-cart', () => {
  it('agrega un producto nuevo y respeta la existencia disponible', () => {
    const primero = agregarProductoAlCarrito([], producto);
    expect(primero.accion).toBe('agregado');
    expect(primero.carrito.length).toBe(1);
    expect(primero.carrito[0].subtotal).toBe(25);

    const segundo = agregarProductoAlCarrito(primero.carrito, producto);
    expect(segundo.accion).toBe('incrementado');
    expect(segundo.carrito[0].cantidad).toBe(2);
    expect(segundo.carrito[0].subtotal).toBe(50);

    const tercero = agregarProductoAlCarrito(segundo.carrito, producto);
    expect(tercero.accion).toBe('limite');
    expect(tercero.carrito).toBe(segundo.carrito);
  });

  it('rechaza productos sin existencia', () => {
    const resultado = agregarProductoAlCarrito([], { ...producto, existencia: 0 });
    expect(resultado.accion).toBe('sin-existencia');
    expect(resultado.carrito).toEqual([]);
  });

  it('incrementa, decrementa y elimina artículos del carrito', () => {
    const inicial = agregarProductoAlCarrito([], { ...producto, existencia: 5 }).carrito;
    const incrementado = incrementarItemEnCarrito(inicial, '1');
    expect(incrementado.aplicado).toBeTrue();
    expect(incrementado.carrito[0].cantidad).toBe(2);

    const decrementado = decrementarItemEnCarrito(incrementado.carrito, '1');
    expect(decrementado[0].cantidad).toBe(1);

    const eliminado = decrementarItemEnCarrito(decrementado, '1');
    expect(eliminado).toEqual([]);
    expect(eliminarItemDelCarrito(inicial.concat(inicial), '1')).toEqual([]);
  });

  it('calcula total, cantidad de artículos y cambio', () => {
    const carrito: ItemVenta[] = [
      {
        id: '1',
        nombre: 'Jugo',
        precioUnitario: 25,
        cantidad: 2,
        existenciaDisponible: 5,
        subtotal: 50,
        imagen: null,
      },
    ];
    expect(calcularTotalVenta(carrito, 5)).toBe(55);
    expect(calcularCantidadArticulosVenta(carrito, 5)).toBe(3);
    expect(calcularCambioVenta('EFECTIVO', 100, 55)).toBe(45);
    expect(calcularCambioVenta('TARJETA', 100, 55)).toBe(0);
  });
});
