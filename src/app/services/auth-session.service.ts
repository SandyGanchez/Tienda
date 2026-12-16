import { inject, Injectable } from '@angular/core';
import { AuthSession } from '../models/auth';
import { BaseSessionStore } from './session/base-session-store';
import { LocalStorageDriver } from './storage/local-storage.driver';

/**
 * =========================================================================
 * Liskov Substitution Principle (LSP) - Auth Session Store
 * =========================================================================
 * Subtipo de BaseSessionStore para empleados/administradores.
 * Utiliza LocalStorageDriver para persistir la sesión en el dispositivo/navegador.
 */
@Injectable({ providedIn: 'root' })
export class AuthSessionStore extends BaseSessionStore<AuthSession> {
  constructor() {
    const localDriver = inject(LocalStorageDriver);
    try {
      const legacy = sessionStorage.getItem('tienda.auth.session');
      if (legacy && !localDriver.getItem('tienda.auth.session')) {
        localDriver.setItem('tienda.auth.session', legacy);
        sessionStorage.removeItem('tienda.auth.session');
      }
    } catch {
      // Ignorar fallos de acceso a sessionStorage
    }
    super('tienda.auth.session', localDriver);
  }
}
