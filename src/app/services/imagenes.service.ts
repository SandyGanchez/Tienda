import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class ImagenesService {
  readonly AVATAR_GENERICO = 'assets/img/default-avatar.svg';
  private readonly fallidas = new Set<string>();
  private readonly UPLOADS_CDN_URL = environment.UPLOADS_CDN_URL.replace(/\/+$/, '');

  constructor() {
    try {
      // Limpiar URLs fallidas guardadas anteriormente para permitir recarga de imágenes ahora activas
      sessionStorage.removeItem('tienda_img_fallidas');
    } catch {
      // Ignorar errores en entornos sin sessionStorage
    }
  }

  resolver(ruta: string | null | undefined): string | null {
    if (!ruta) return null;
    const url = ruta.trim();
    if (!url || this.esFallida(url)) return null;
    return this.normalizarUrl(url);
  }

  resolverAvatar(ruta: string | null | undefined): string {
    const res = this.resolver(ruta);
    return res || this.AVATAR_GENERICO;
  }

  private normalizarUrl(valor: string): string | null {
    // Las claves de comprobantes privados nunca se resuelven a una URL pública.
    if (valor.startsWith('comprobantes/')) return null;

    if (/^https?:\/\//i.test(valor)) {
      try {
        const url = new URL(valor);
        if (/(^|\.)amazonaws\.com$/i.test(url.hostname)) {
          const legacy = url.pathname.match(/^\/(productos|tienda)\/(.+)$/);
          if (legacy) return `${this.UPLOADS_CDN_URL}/uploads/${legacy[1]}/${legacy[2]}`;
          const cdnPath = url.pathname.match(/^\/uploads\/(productos|tienda)\/(.+)$/);
          if (cdnPath) return `${this.UPLOADS_CDN_URL}/uploads/${cdnPath[1]}/${cdnPath[2]}`;
          if (url.pathname.startsWith('/comprobantes/')) return null;
        }
        return valor;
      } catch {
        return null;
      }
    }

    if (valor.startsWith('/uploads/productos/') || valor.startsWith('/uploads/tienda/')) {
      return `${this.UPLOADS_CDN_URL}${valor}`;
    }
    if (valor.startsWith('uploads/productos/') || valor.startsWith('uploads/tienda/')) {
      return `${this.UPLOADS_CDN_URL}/${valor}`;
    }
    if (valor.startsWith('productos/') || valor.startsWith('tienda/')) {
      return `${this.UPLOADS_CDN_URL}/uploads/${valor}`;
    }
    return valor.startsWith('/') ? `${environment.API_BASE_URL}${valor}` : valor;
  }

  marcarFallida(ruta: string | null | undefined): void {
    if (!ruta) return;
    const url = ruta.trim();
    if (!url) return;
    this.fallidas.add(url);
    try {
      sessionStorage.setItem('tienda_img_fallidas', JSON.stringify([...this.fallidas]));
    } catch {
      // Ignorar
    }
  }

  esFallida(ruta: string | null | undefined): boolean {
    if (!ruta) return false;
    return this.fallidas.has(ruta.trim());
  }

  limpiarFallida(ruta: string | null | undefined): void {
    if (!ruta) return;
    const url = ruta.trim();
    this.fallidas.delete(url);
    try {
      sessionStorage.setItem('tienda_img_fallidas', JSON.stringify([...this.fallidas]));
    } catch {
      // Ignorar
    }
  }
}
