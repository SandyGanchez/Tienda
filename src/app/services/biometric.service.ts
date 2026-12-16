import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { BiometricAuth, CheckBiometryResult } from '@aparajita/capacitor-biometric-auth';

export const BIOMETRIC_ENABLED_STORAGE_KEY = 'tienda.biometric.enabled';

export function biometriaHabilitadaEnStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(BIOMETRIC_ENABLED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export interface BiometricAuthResult {
  exito: boolean;
  cancelado?: boolean;
  error?: string;
}

@Injectable({
  providedIn: 'root',
})
export class BiometricService {
  private _disponible = false;
  private _habilitado = false;
  private _inicializado = false;
  private _autenticando = false;
  private _sesionDesbloqueada = false;

  get esAndroid(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  }

  get disponible(): boolean {
    return this._disponible;
  }

  get habilitado(): boolean {
    return this._habilitado;
  }

  get sesionDesbloqueada(): boolean {
    return this._sesionDesbloqueada;
  }

  /**
   * Indica si es seguro hidratar la sesión persistida en memoria.
   * En web o sin biometría habilitada siempre es true; en Android con
   * biometría habilitada exige una autenticación biométrica exitosa previa.
   */
  get puedeRestaurarSesion(): boolean {
    if (!Capacitor.isNativePlatform()) return true;
    if (!biometriaHabilitadaEnStorage()) return true;
    return this._sesionDesbloqueada;
  }

  async inicializar(): Promise<void> {
    if (this._inicializado) return;

    if (!this.esAndroid) {
      this._disponible = false;
      this._habilitado = false;
      this._inicializado = true;
      return;
    }

    try {
      const check: CheckBiometryResult = await BiometricAuth.checkBiometry();
      this._disponible = Boolean(check.isAvailable);

      // Si el hardware no está disponible, deshabilitar automáticamente la preferencia
      if (!this._disponible) {
        this._habilitado = false;
        try {
          localStorage.removeItem(BIOMETRIC_ENABLED_STORAGE_KEY);
        } catch {
          // Silencioso
        }
      } else {
        const guardado = localStorage.getItem(BIOMETRIC_ENABLED_STORAGE_KEY);
        this._habilitado = guardado === 'true';
      }
    } catch (error) {
      console.warn('[BiometricService] No fue posible verificar sensores biométricos:', error);
      this._disponible = false;
      this._habilitado = false;
    } finally {
      this._inicializado = true;
    }
  }

  async setHabilitado(activar: boolean): Promise<boolean> {
    if (!this.esAndroid || !this._disponible) {
      this._habilitado = false;
      return false;
    }

    if (!activar) {
      this._habilitado = false;
      try {
        localStorage.removeItem(BIOMETRIC_ENABLED_STORAGE_KEY);
      } catch {
        // Silencioso
      }
      return true;
    }

    // Al activar, solicitar verificación biométrica inmediata para confirmar identidad
    const resultado = await this.autenticar(
      'Confirma tu huella dactilar o rostro para habilitar el acceso biométrico.',
    );

    if (resultado.exito) {
      this._habilitado = true;
      this._sesionDesbloqueada = true;
      try {
        localStorage.setItem(BIOMETRIC_ENABLED_STORAGE_KEY, 'true');
      } catch {
        // Silencioso
      }
      return true;
    }

    return false;
  }

  async autenticar(motivo = 'Confirma tu identidad para continuar'): Promise<BiometricAuthResult> {
    if (!this.esAndroid) {
      return { exito: false, error: 'La biometría solo está disponible en dispositivos Android.' };
    }

    if (this._autenticando) {
      console.warn('[BiometricService] Autenticación biométrica ya en curso, ignorando llamada simultánea.');
      return { exito: false, cancelado: true, error: 'Autenticación biométrica ya en curso.' };
    }

    this._autenticando = true;
    try {
      await BiometricAuth.authenticate({
        reason: motivo,
        cancelTitle: 'Cancelar',
        allowDeviceCredential: true,
        androidTitle: 'Acceso Biométrico',
        androidSubtitle: 'Tienda Doña Paty',
      });
      this._sesionDesbloqueada = true;
      return { exito: true };
    } catch (error: any) {
      const mensaje = error?.message || '';
      const codigo = error?.code || '';

      const esCancelacion =
        codigo === 'userCancel' ||
        codigo === 'systemCancel' ||
        codigo === 'appCancel' ||
        codigo === 'userFallback' ||
        mensaje.toLowerCase().includes('cancel');

      if (esCancelacion) {
        return { exito: false, cancelado: true };
      }

      console.warn('[BiometricService] Error en autenticación biométrica:', error);
      return {
        exito: false,
        error: mensaje || 'No fue posible validar tus datos biométricos.',
      };
    } finally {
      this._autenticando = false;
    }
  }
}
