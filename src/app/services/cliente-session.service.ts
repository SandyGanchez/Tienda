import { inject, Injectable } from '@angular/core';
import { ClienteAuthSession } from '../models/cliente-auth';
import { BaseSessionStore } from './session/base-session-store';
import { LocalStorageDriver } from './storage/local-storage.driver';

/**
 * =========================================================================
 * Liskov Substitution Principle (LSP) - Cliente Session Store
 * =========================================================================
 * Subtipo de BaseSessionStore para clientes de la tienda online.
 * Utiliza LocalStorageDriver para persistir la sesión en el dispositivo/navegador.
 */
@Injectable({ providedIn: 'root' })
export class ClienteSessionStore extends BaseSessionStore<ClienteAuthSession> {
  constructor() {
    const localDriver = inject(LocalStorageDriver);
    try {
      const legacy = sessionStorage.getItem('tienda.cliente.auth.session');
      if (legacy && !localDriver.getItem('tienda.cliente.auth.session')) {
        localDriver.setItem('tienda.cliente.auth.session', legacy);
        sessionStorage.removeItem('tienda.cliente.auth.session');
      }
    } catch {
      // Ignorar fallos de acceso a sessionStorage
    }
    super('tienda.cliente.auth.session', localDriver);
  }
}
