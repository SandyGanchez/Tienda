import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { ClienteAdmin, ClientesFiltros } from '../models/cliente';
import { CrearClienteRapidoDto } from '../models/fiado';

@Injectable({ providedIn: 'root' })
export class ClientesService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.API_BASE_URL}/clientes`;

  listar(filtros: ClientesFiltros = {}): Observable<ClienteAdmin[]> {
    let params = new HttpParams();
    const q = (filtros.q || '').trim();
    if (q) params = params.set('q', q);
    if (filtros.estado) params = params.set('estado', filtros.estado);
    if (filtros.deuda) params = params.set('deuda', filtros.deuda);
    return this.http.get<ClienteAdmin[]>(this.url, { params });
  }

  obtener(id: string | number): Observable<ClienteAdmin> {
    return this.http.get<ClienteAdmin>(`${this.url}/${id}`);
  }

  crear(dto: CrearClienteRapidoDto): Observable<ClienteAdmin> {
    return this.http.post<ClienteAdmin>(this.url, dto);
  }

  actualizar(id: string | number, dto: CrearClienteRapidoDto): Observable<ClienteAdmin> {
    return this.http.put<ClienteAdmin>(`${this.url}/${id}`, dto);
  }

  cambiarEstado(id: string | number, estado: boolean): Observable<ClienteAdmin> {
    return this.http.patch<ClienteAdmin>(`${this.url}/${id}/estado`, { estado });
  }
}
