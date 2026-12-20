export interface ClienteAdmin {
  id: string | null;
  nombreCompleto: string;
  nombre: string;
  apellidoPat: string | null;
  apellidoMat: string | null;
  correo: string | null;
  telefono: string | null;
  direccion: string | null;
  notas: string | null;
  saldoDeudor: number;
  limiteCredito: number | null;
  ultimoAbono: string | null;
  ultimoCargo: string | null;
  estado: boolean;
  fechaRegistro: string | null;
  ultimoAcceso: string | null;
  esClienteApp: boolean;
  fotoPerfil: string | null;
}

export interface ClientesFiltros {
  q?: string;
  estado?: 'todos' | 'activos' | 'inactivos';
  deuda?: 'todas' | 'con-deuda' | 'sin-deuda';
}
