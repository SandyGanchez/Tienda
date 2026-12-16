import { encodeId } from '../utils/formatters';
import { normalizarUrlArchivoPublico } from '../config/s3';

export interface MarcaDtoInput {
  idMarca?: number;
  nombreMarca?: string;
  descripMarca?: string | null;
}

export interface CategoriaDtoInput {
  idCat?: number;
  nombreCat?: string;
  descripCat?: string | null;
}

export interface SucursalDtoInput {
  idSuc?: number;
  nombreSuc?: string;
  descripcionSuc?: string | null;
  telefonoSuc?: string | null;
  correoSuc?: string | null;
  paginaWebSuc?: string | null;
  redSocialSuc?: string | null;
  logoSuc?: string | null;
  direccion?:
    | string
    | {
        pais?: string;
        estado?: string;
        municipio?: string;
        colonia?: string;
        calle?: string;
        noExt?: string;
        noInt?: string;
        codPostal?: string;
      }
    | null;
}

export interface MarcaDto {
  id: string | null;
  nombre: string | undefined;
  descripcion: string | null | undefined;
}

export interface CategoriaDto {
  id: string | null;
  nombre: string | undefined;
  descripcion: string | null | undefined;
}

export interface SucursalDto {
  id: string | null;
  nombre: string | undefined;
  descripcion: string | null;
  telefono: string | null;
  correo: string | null;
  paginaWeb: string | null;
  redSocial: string | null;
  logo: string | null;
  direccion: string | null;
}

export interface SucursalPublicaDto {
  id: string | null;
  nombre: string | undefined;
  descripcion: string | null;
  logo: string | null;
}

export const toMarcaDto = (marca: MarcaDtoInput | null): MarcaDto | null => {
  if (!marca) return null;
  return {
    id: encodeId(marca.idMarca),
    nombre: marca.nombreMarca,
    descripcion: marca.descripMarca,
  };
};

export const toCategoriaDto = (categoria: CategoriaDtoInput | null): CategoriaDto | null => {
  if (!categoria) return null;
  return {
    id: encodeId(categoria.idCat),
    nombre: categoria.nombreCat,
    descripcion: categoria.descripCat,
  };
};

export const toSucursalDto = (sucursal: SucursalDtoInput | null): SucursalDto | null => {
  if (!sucursal) return null;
  const d = sucursal.direccion;
  const direccionStr =
    d && typeof d === 'object'
      ? [d.calle, [d.noExt, d.noInt].filter(Boolean).join(' '), d.colonia, d.municipio, d.estado, d.codPostal, d.pais]
          .filter(Boolean)
          .join(', ') || null
      : typeof d === 'string'
        ? d
        : null;

  return {
    id: encodeId(sucursal.idSuc),
    nombre: sucursal.nombreSuc,
    descripcion: sucursal.descripcionSuc || null,
    telefono: sucursal.telefonoSuc || null,
    correo: sucursal.correoSuc || null,
    paginaWeb: sucursal.paginaWebSuc || null,
    redSocial: sucursal.redSocialSuc || null,
    logo: normalizarUrlArchivoPublico(sucursal.logoSuc),
    direccion: direccionStr,
  };
};

export const toSucursalPublicaDto = (sucursal: SucursalDtoInput | null): SucursalPublicaDto | null => {
  if (!sucursal) return null;
  return {
    id: encodeId(sucursal.idSuc),
    nombre: sucursal.nombreSuc,
    descripcion: sucursal.descripcionSuc || null,
    logo: normalizarUrlArchivoPublico(sucursal.logoSuc),
  };
};
