import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

/**
 * Adaptador de almacenamiento seguro nativo (Android Keystore AES-GCM / iOS Keychain).
 * En web no se usa: la persistencia web sigue en LocalStorageDriver.
 */
@Injectable({ providedIn: 'root' })
export class SecureStorageService {
  private readonly nativo = Capacitor.isNativePlatform();

  get disponible(): boolean {
    return this.nativo;
  }

  async obtener(clave: string): Promise<string | null> {
    if (!this.nativo) return null;
    try {
      const valor = await SecureStorage.getItem(clave);
      return typeof valor === 'string' ? valor : null;
    } catch (error) {
      console.warn(`[SecureStorage] No se pudo leer "${clave}":`, error);
      return null;
    }
  }

  async guardar(clave: string, valor: string): Promise<void> {
    if (!this.nativo) return;
    try {
      await SecureStorage.setItem(clave, valor);
    } catch (error) {
      console.warn(`[SecureStorage] No se pudo guardar "${clave}":`, error);
    }
  }

  async eliminar(clave: string): Promise<void> {
    if (!this.nativo) return;
    try {
      await SecureStorage.removeItem(clave);
    } catch (error) {
      console.warn(`[SecureStorage] No se pudo eliminar "${clave}":`, error);
    }
  }
}
