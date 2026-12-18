import { ApplicationRef, inject, Injectable } from '@angular/core';

/**
 * Fuerza un tick de detección de cambios en modo zoneless.
 *
 * Marca las vistas raíz como sucias; al refrescarse, Angular recorre sus vistas
 * hijas (componentes y rutas activas) actualizando la plantilla completa.
 * Se usa como puente para operaciones asíncronas que no pasan por señales.
 */
@Injectable({ providedIn: 'root' })
export class ZonelessRefreshService {
  private readonly appRef = inject(ApplicationRef);

  refresh(): void {
    for (const component of this.appRef.components) {
      component.changeDetectorRef.markForCheck();
    }
  }
}
