import { inject, Injectable } from '@angular/core';
import { AuthSession } from '../models/auth';
import { LocalStorageDriver } from './storage/local-storage.driver';
import { SecureStorageService } from './storage/secure-storage.service';
import { PersistentSessionStore } from './session/persistent-session-store';
import { normalizarSesionEmpleado } from './session/session-codec';

/**
 * Store de sesión de empleados. En web persiste en localStorage; en nativo
 * utiliza SecureStorage (Android Keystore / iOS Keychain) y se hidrata
 * explícitamente tras validar biometría cuando está habilitada.
 */
@Injectable({ providedIn: 'root' })
export class AuthSessionStore extends PersistentSessionStore<AuthSession> {
  constructor() {
    const local = inject(LocalStorageDriver);
    const secure = inject(SecureStorageService);
    super('tienda.auth.session', normalizarSesionEmpleado, { local, secure });
  }
}
