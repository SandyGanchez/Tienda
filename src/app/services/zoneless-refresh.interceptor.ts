import { HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { ZonelessRefreshService } from './zoneless-refresh.service';

/**
 * Puente entre peticiones HTTP y el scheduler zoneless de Angular.
 *
 * Al finalizar cada petición marca las vistas raíz para refrescar la UI después
 * de que los suscriptores (incluidos los `await` sobre `firstValueFrom`) hayan
 * actualizado el estado de los componentes. Así las vistas siguen refrescándose
 * sin Zone.js.
 */
@Injectable()
export class ZonelessRefreshInterceptor implements HttpInterceptor {
  private readonly refresh = inject(ZonelessRefreshService);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    return next.handle(req).pipe(finalize(() => this.refresh.refresh()));
  }
}
