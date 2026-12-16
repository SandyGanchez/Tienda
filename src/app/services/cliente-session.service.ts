import { inject, Injectable } from '@angular/core';
import { ClienteAuthSession } from '../models/cliente-auth';
import { LocalStorageDriver } from './storage/local-storage.driver';
import { SecureStorageService } from './storage/secure-storage.service';
import { PersistentSessionStore } from './session/persistent-session-store';
import { normalizarSesionCliente } from './session/session-codec';

/**
 * Store de sesión de clientes de la tienda online.
 */
@Injectable({ providedIn: 'root' })
export class ClienteSessionStore extends PersistentSessionStore<ClienteAuthSession> {
  constructor() {
    const local = inject(LocalStorageDriver);
    const secure = inject(SecureStorageService);
    super('tienda.cliente.auth.session', normalizarSesionCliente, { local, secure });
  }
}
