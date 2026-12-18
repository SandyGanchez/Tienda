import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';
import { resolverAudienciaApi } from './auth/api-audience';
import { API_BASE_URL, AUTH_SESSION_STORE, CLIENTE_SESSION_STORE } from './tokens';

type OrigenToken = 'empleado' | 'cliente';

/**
 * Adjunta el Bearer token únicamente cuando la ruta y la sesión corresponden
 * a la misma audiencia (empleado vs cliente vs notificaciones). No existen
 * tokens offline ni fallback cruzado entre sesiones.
 */
@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly auth = inject(AUTH_SESSION_STORE);
  private readonly clienteAuth = inject(CLIENTE_SESSION_STORE);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    const audiencia = resolverAudienciaApi(req.url, this.apiBaseUrl);
    if (audiencia === 'externo' || audiencia === 'publico') {
      return next.handle(req);
    }

    let token: string | null = null;
    let origen: OrigenToken = 'empleado';

    if (audiencia === 'cliente') {
      token = this.clienteAuth.token;
      origen = 'cliente';
    } else if (audiencia === 'notificaciones') {
      if (this.auth.token) {
        token = this.auth.token;
        origen = 'empleado';
      } else {
        token = this.clienteAuth.token;
        origen = 'cliente';
      }
    } else {
      token = this.auth.token;
      origen = 'empleado';
    }

    if (!token) {
      return next.handle(req);
    }

    const autenticada = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
    return next.handle(autenticada).pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          if (origen === 'cliente') this.clienteAuth.limpiar();
          else this.auth.limpiar();
        }
        return throwError(() => error);
      }),
    );
  }
}
