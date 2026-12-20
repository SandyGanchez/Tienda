export const DOMINIO_CORREO_PLACEHOLDER = 'tienda.local';

export function normalizarTelefono(valor: unknown): string {
  if (typeof valor === 'number') return String(valor).replace(/[^0-9]/g, '');
  return typeof valor === 'string' ? valor.replace(/[^0-9]/g, '') : '';
}

export function normalizarCorreo(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const correo = valor.trim().toLowerCase();
  return correo || null;
}

export function esCorreoPlaceholder(correo?: string | null): boolean {
  if (!correo) return false;
  return correo.trim().toLowerCase().endsWith(`@${DOMINIO_CORREO_PLACEHOLDER}`);
}

export function correoVisible(correo?: string | null): string | null {
  const normalizado = normalizarCorreo(correo);
  if (!normalizado || esCorreoPlaceholder(normalizado)) return null;
  return normalizado;
}

export function nombreCompletoCliente(cliente: {
  nombreCliente?: string | null;
  apellidoPatCliente?: string | null;
  apellidoMatCliente?: string | null;
}): string {
  return [cliente.nombreCliente, cliente.apellidoPatCliente, cliente.apellidoMatCliente]
    .map((parte) => (parte || '').trim())
    .filter(Boolean)
    .join(' ');
}

export function normalizarTextoBusqueda(valor: unknown): string {
  if (typeof valor !== 'string') return '';
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-MX')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatearIsoFecha(valor: Date = new Date()): string {
  return valor.toISOString();
}
