import type { Page } from '@playwright/test';

export const EMPLEADO_ADMIN = {
  id: '1',
  idEmp: 1,
  nombre: 'Ana Admin',
  nombreEmp: 'Ana',
  apellidoPatEmp: 'Admin',
  apellidoMatEmp: 'Prueba',
  correo: 'admin@tienda.test',
  telefono: null,
  fechaIngreso: null,
  fotoPerfil: null,
  cargoId: '1',
  idCargo: 1,
  cargo: 'ADMINISTRADOR',
  sucursalId: '1',
  idSuc: 1,
  nombreSuc: 'Sucursal Centro',
  estadoEmp: true,
};

export const EMPLEADO_CAJERO = {
  ...EMPLEADO_ADMIN,
  id: '2',
  idEmp: 2,
  nombre: 'Carla Cajera',
  nombreEmp: 'Carla',
  correo: 'cajero@tienda.test',
  cargoId: '2',
  idCargo: 2,
  cargo: 'CAJERO',
};

export const CLIENTE_SESION = {
  modo: 'online' as const,
  token: 'jwt-cliente-e2e',
  cliente: {
    id: '10',
    nombre: 'Cliente Prueba',
    apellidoPat: 'Prueba',
    apellidoMat: 'Uno',
    correo: 'cliente@tienda.test',
    fotoPerfil: null,
    estadoCliente: true,
    fechaRegistro: '2026-01-01T00:00:00.000Z',
    ultimoAcceso: null,
    rol: 'CLIENTE' as const,
  },
};

export const SESSION_KEYS = {
  empleado: 'tienda.auth.session',
  cliente: 'tienda.cliente.auth.session',
} as const;

export async function seedEmpleado(page: Page, empleado: Record<string, unknown> = EMPLEADO_ADMIN): Promise<void> {
  await page.goto('/login');
  await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [
    SESSION_KEYS.empleado,
    {
      modo: 'online',
      token: 'jwt-empleado-e2e',
      empleado,
    },
  ] as const);
}

export async function seedCliente(page: Page): Promise<void> {
  await page.goto('/login');
  await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [
    SESSION_KEYS.cliente,
    CLIENTE_SESION,
  ] as const);
}

export function productoPublico(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '1',
    uuid: 'prod-1',
    nombre: 'Jugo de Naranja',
    precioVenta: 25,
    existencia: 10,
    stockMinimo: 2,
    tamano: '500 ml',
    presentacion: 'Botella',
    tipo: 'Bebida',
    imagen: null,
    categoria: 'Bebidas',
    marca: 'Del Valle',
    ...overrides,
  };
}

export function productoAdmin(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '1',
    uuid: 'prod-1',
    nombre: 'Jugo de Naranja',
    precioVenta: 25,
    costo: 15,
    existencia: 10,
    stockMinimo: 2,
    tamano: '500 ml',
    presentacion: 'Botella',
    tipo: 'Bebida',
    codigoQR: 'QR-001',
    sku: 'SKU-001',
    imagen: null,
    idCat: 1,
    idMarca: 1,
    categoria: { id: 1, nombre: 'Bebidas' },
    marca: { id: 1, nombre: 'Del Valle' },
    activo: true,
    ...overrides,
  };
}
