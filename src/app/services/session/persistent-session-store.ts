import { Capacitor } from '@capacitor/core';
import { LocalStorageDriver } from '../storage/local-storage.driver';
import { MemoryStorageDriver } from '../storage/memory-storage.driver';
import { SecureStorageService } from '../storage/secure-storage.service';
import { BaseSessionStore, SessionNormalizer, SessionPrincipal } from './base-session-store';

export interface PersistentSessionDeps {
  local: LocalStorageDriver;
  secure: SecureStorageService;
}

/**
 * Sesión con persistencia según plataforma:
 * - Web: localStorage síncrono con normalización/limpieza de legacies.
 * - Nativo (Android/iOS): memoria + SecureStorage (Keystore/Keychain) asíncrono;
 *   nunca autocarga el token en memoria antes de hidratar explícitamente
 *   (lo que permite validar biometría primero).
 */
export abstract class PersistentSessionStore<T extends SessionPrincipal & object> extends BaseSessionStore<T> {
  protected readonly esNativo: boolean;
  private readonly secureStorage: SecureStorageService;
  private readonly migracionLegacy: Promise<void> | null;

  constructor(clave: string, normalizador: SessionNormalizer<T>, deps: PersistentSessionDeps) {
    const esNativo = Capacitor.isNativePlatform();

    let migracionLegacy: Promise<void> | null = null;

    if (!esNativo) {
      try {
        const legacy = sessionStorage.getItem(clave);
        if (legacy && !deps.local.getItem(clave)) {
          deps.local.setItem(clave, legacy);
          sessionStorage.removeItem(clave);
        }
      } catch {
        // Ignorar fallos de sessionStorage
      }
    } else {
      // En nativo, cualquier sesión legacy en localStorage/sessionStorage se mueve
      // al almacén seguro (Keystore/Keychain) sin cargarla en memoria y se borra del claro.
      const legacy = leerLegacyWeb(clave);
      if (legacy) {
        limpiarLegacyWeb(clave);
        migracionLegacy = deps.secure
          .obtener(clave)
          .then((existente) => (existente ? undefined : deps.secure.guardar(clave, legacy)))
          .catch(() => undefined);
      }
    }

    super(clave, esNativo ? new MemoryStorageDriver() : deps.local, !esNativo, normalizador);

    this.esNativo = esNativo;
    this.secureStorage = deps.secure;
    this.migracionLegacy = migracionLegacy;

    if (!esNativo && this.sesion) {
      try {
        deps.local.setItem(clave, JSON.stringify(this.sesion));
      } catch {
        // Ignorar
      }
    }
  }

  override limpiar(): void {
    super.limpiar();
    if (this.esNativo) {
      void this.eliminarPersistida();
    }
  }

  async tienePersistida(): Promise<boolean> {
    if (!this.esNativo) return this.sesion !== null;
    if (this.migracionLegacy) await this.migracionLegacy;
    const seguro = await this.secureStorage.obtener(this.clave);
    if (seguro) return true;
    return leerLegacyWeb(this.clave) !== null;
  }

  async hidratarDesdeDisco(): Promise<void> {
    if (!this.esNativo) return;

    if (this.migracionLegacy) await this.migracionLegacy;
    const seguro = await this.secureStorage.obtener(this.clave);
    let sesion = this.parsearSesion(seguro);
    if (seguro && !sesion) {
      await this.secureStorage.eliminar(this.clave);
    }

    if (!sesion) {
      const legacy = leerLegacyWeb(this.clave);
      if (legacy) {
        sesion = this.parsearSesion(legacy);
        if (sesion) {
          await this.secureStorage.guardar(this.clave, JSON.stringify(sesion));
        }
        limpiarLegacyWeb(this.clave);
      }
    }

    this.hidratar(sesion);
  }

  async persistir(sesion: T): Promise<void> {
    if (!this.esNativo) return;
    await this.secureStorage.guardar(this.clave, JSON.stringify(sesion));
  }

  async eliminarPersistida(): Promise<void> {
    if (!this.esNativo) return;
    await this.secureStorage.eliminar(this.clave);
    limpiarLegacyWeb(this.clave);
  }
}

function leerLegacyWeb(clave: string): string | null {
  try {
    return localStorage.getItem(clave) ?? sessionStorage.getItem(clave);
  } catch {
    return null;
  }
}

function limpiarLegacyWeb(clave: string): void {
  try {
    localStorage.removeItem(clave);
    sessionStorage.removeItem(clave);
  } catch {
    // Ignorar
  }
}
