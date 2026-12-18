import { ItemVenta, MetodoPago, ProductoPos } from '../models/venta';

export type AccionAgregarProducto = 'agregado' | 'incrementado' | 'sin-existencia' | 'limite';

export interface ResultadoAgregarProducto {
  carrito: ItemVenta[];
  accion: AccionAgregarProducto;
}

export interface ResultadoOperacionCarrito {
  carrito: ItemVenta[];
  aplicado: boolean;
}

/** Calcula la cantidad total de artículos del ticket, incluyendo el extra sin código. */
export function calcularCantidadArticulosVenta(carrito: ItemVenta[], montoNotaAdicional: number | null): number {
  const articulos = carrito.reduce((total, item) => total + Number(item.cantidad), 0);
  return articulos + (Number(montoNotaAdicional || 0) > 0 ? 1 : 0);
}

/** Calcula el total a pagar sumando el extra sin código cuando corresponde. */
export function calcularTotalVenta(carrito: ItemVenta[], montoNotaAdicional: number | null): number {
  const totalCarrito = carrito.reduce((suma, item) => suma + Number(item.subtotal), 0);
  const montoExtra = Math.max(0, Number(montoNotaAdicional || 0));
  return Number((totalCarrito + montoExtra).toFixed(2));
}

/** Calcula el cambio solo para pagos en efectivo. */
export function calcularCambioVenta(metodoPago: MetodoPago, montoRecibido: number | null, total: number): number {
  if (metodoPago !== 'EFECTIVO') return 0;
  return Math.max(0, Number(montoRecibido || 0) - total);
}

/** Agrega un producto respetando la existencia disponible y suma unidades si ya existe. */
export function agregarProductoAlCarrito(carrito: ItemVenta[], producto: ProductoPos): ResultadoAgregarProducto {
  const stock = Math.max(0, Math.trunc(Number(producto.existencia ?? 0)));
  if (!Number.isFinite(stock) || stock <= 0) {
    return { carrito, accion: 'sin-existencia' };
  }

  const existente = carrito.find((item) => String(item.id) === String(producto.id));
  if (existente) {
    if (existente.cantidad >= stock) {
      return { carrito, accion: 'limite' };
    }
    const actualizado: ItemVenta = {
      ...existente,
      cantidad: existente.cantidad + 1,
      subtotal: existente.precioUnitario * (existente.cantidad + 1),
      existenciaDisponible: stock,
    };
    return {
      carrito: carrito.map((item) => (item.id === existente.id ? actualizado : item)),
      accion: 'incrementado',
    };
  }

  const precio = Number(producto.precioVenta);
  const nuevo: ItemVenta = {
    id: String(producto.id),
    nombre: producto.nombre,
    precioUnitario: precio,
    cantidad: 1,
    existenciaDisponible: stock,
    subtotal: precio,
    imagen: producto.imagen,
  };
  return { carrito: [...carrito, nuevo], accion: 'agregado' };
}

/** Incrementa una unidad si el artículo existe y no superó su existencia disponible. */
export function incrementarItemEnCarrito(carrito: ItemVenta[], id: string): ResultadoOperacionCarrito {
  const item = carrito.find((actual) => String(actual.id) === String(id));
  if (!item || item.cantidad >= item.existenciaDisponible) {
    return { carrito, aplicado: false };
  }
  const cantidad = item.cantidad + 1;
  return {
    carrito: carrito.map((actual) =>
      String(actual.id) === String(id) ? { ...actual, cantidad, subtotal: actual.precioUnitario * cantidad } : actual,
    ),
    aplicado: true,
  };
}

/** Disminuye una unidad; si era la última unidad, elimina el artículo del ticket. */
export function decrementarItemEnCarrito(carrito: ItemVenta[], id: string): ItemVenta[] {
  const item = carrito.find((actual) => String(actual.id) === String(id));
  if (!item) return carrito;
  if (item.cantidad <= 1) {
    return carrito.filter((actual) => String(actual.id) !== String(id));
  }
  const cantidad = item.cantidad - 1;
  return carrito.map((actual) =>
    String(actual.id) === String(id) ? { ...actual, cantidad, subtotal: actual.precioUnitario * cantidad } : actual,
  );
}

/** Elimina por completo un artículo del ticket. */
export function eliminarItemDelCarrito(carrito: ItemVenta[], id: string): ItemVenta[] {
  return carrito.filter((actual) => String(actual.id) !== String(id));
}
