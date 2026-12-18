import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { ProductoParaCarrito } from '../models/carrito';

export interface ProductoCatalogoPublico extends ProductoParaCarrito {
  uuid?: string | null;
  tipo?: string | null;
  marca?: string | { id?: string | null; nombre?: string | null } | null;
  categoria?: string | { id?: string | null; nombre?: string | null } | null;
  stockMinimo?: number | null;
}

export interface CategoriaPublica {
  id: string;
  nombre: string;
}

export interface PaginaCatalogoPublico {
  items: ProductoCatalogoPublico[];
  nextCursor: string | null;
  hasMore: boolean;
  categorias?: Array<{ id?: string | null; nombre?: string | null } | null>;
}

export interface ConsultaCatalogoPublico {
  limit?: number;
  cursor?: string | null;
  q?: string;
  idCat?: string | null;
  idMarca?: string | null;
}

@Injectable({ providedIn: 'root' })
export class CatalogoPublicoService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.API_BASE_URL;

  obtenerPagina(consulta: ConsultaCatalogoPublico = {}): Observable<PaginaCatalogoPublico> {
    let params = new HttpParams().set('limit', String(consulta.limit ?? 16));
    if (consulta.cursor) params = params.set('cursor', consulta.cursor);
    const termino = consulta.q?.trim();
    if (termino) params = params.set('q', termino);
    if (consulta.idCat) params = params.set('idCat', consulta.idCat);
    if (consulta.idMarca) params = params.set('idMarca', consulta.idMarca);

    return this.http.get<PaginaCatalogoPublico>(`${this.apiBaseUrl}/public/productos`, { params });
  }
}
