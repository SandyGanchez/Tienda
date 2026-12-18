import { inject, Injectable } from '@angular/core';
import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { ScanFeedbackService } from '../services/scan-feedback.service';

export interface PosScanResult {
  codigo: string | null;
  aviso?: string;
}

/**
 * Encapsula el escaneo de códigos del POS (lector de cámara nativo con fallback
 * a foto/ML Kit y escaneo web con BarcodeDetector o selector de archivo).
 */
@Injectable({ providedIn: 'root' })
export class PosScannerService {
  private readonly scanFeedback = inject(ScanFeedbackService);
  private readonly formatos = [
    BarcodeFormat.Ean13,
    BarcodeFormat.Ean8,
    BarcodeFormat.UpcA,
    BarcodeFormat.UpcE,
    BarcodeFormat.Code128,
    BarcodeFormat.QrCode,
  ];

  async preparar(): Promise<void> {
    await this.scanFeedback.preparar();
  }

  precargarModuloEscaner(): void {
    if (Capacitor.getPlatform() === 'android') {
      BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()
        .then(({ available }) => {
          if (!available) {
            void BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {});
          }
        })
        .catch(() => {});
    }
  }

  async escanear(onResultadoPendiente?: (resultado: PosScanResult) => void | Promise<void>): Promise<PosScanResult> {
    if (Capacitor.isNativePlatform()) {
      return this.escanearNativo();
    }
    return this.escanearWeb(onResultadoPendiente);
  }

  private async escanearNativo(): Promise<PosScanResult> {
    const soporte = await BarcodeScanner.isSupported().catch(() => ({ supported: false }));
    let moduloListo = soporte.supported;

    if (soporte.supported && Capacitor.getPlatform() === 'android') {
      try {
        const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
        if (!available) {
          void BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {});
          moduloListo = false;
        }
      } catch {
        moduloListo = false;
      }
    }

    if (moduloListo) {
      try {
        const lectura = await BarcodeScanner.scan({
          formats: this.formatos,
          autoZoom: true,
        });

        const codigo = lectura.barcodes[0]?.rawValue?.trim() || null;
        if (codigo) {
          await this.scanFeedback.feedbackLecturaCorrecta();
          return { codigo };
        }
        return { codigo: null };
      } catch (scanError: unknown) {
        const msg = scanError instanceof Error ? scanError.message.toLowerCase() : String(scanError).toLowerCase();
        if (msg.includes('cancel')) {
          return { codigo: null };
        }
        console.warn('Fallo BarcodeScanner.scan, recurriendo a cámara con foto:', scanError);
      }
    }

    // Fallback nativo: abrir la cámara directamente para tomar una foto y decodificar con ML Kit local
    return this.escanearConFotoNativa();
  }

  private async escanearConFotoNativa(): Promise<PosScanResult> {
    try {
      const permisos = await Camera.checkPermissions().catch(() => ({ camera: 'prompt' }));
      if (permisos.camera !== 'granted') {
        const estado = await Camera.requestPermissions({ permissions: ['camera'] }).catch(() => ({ camera: 'denied' }));
        if (estado.camera !== 'granted') {
          return { codigo: null, aviso: 'Necesitas permitir acceso a la cámara.' };
        }
      }

      const foto = await Camera.getPhoto({
        source: CameraSource.Camera,
        resultType: CameraResultType.Uri,
        quality: 90,
        allowEditing: false,
        saveToGallery: false,
        correctOrientation: true,
      });

      let ruta = foto.path || foto.webPath;
      if (!ruta) return { codigo: null };
      if (ruta.startsWith('/') && !ruta.startsWith('file://') && !ruta.startsWith('content://')) {
        ruta = `file://${ruta}`;
      }

      const resultado = await BarcodeScanner.readBarcodesFromImage({
        path: ruta,
        formats: this.formatos,
      }).catch(() => null);

      const codigo = resultado?.barcodes?.[0]?.rawValue?.trim();
      if (codigo) {
        await this.scanFeedback.feedbackLecturaCorrecta();
        return { codigo };
      }
      return {
        codigo: null,
        aviso: 'Foto capturada. Si el código no se autodetectó, puedes escribirlo manualmente.',
      };
    } catch (camError: unknown) {
      const msg = camError instanceof Error ? camError.message.toLowerCase() : String(camError).toLowerCase();
      if (msg.includes('cancel')) return { codigo: null };
      throw camError;
    }
  }

  private async escanearWeb(
    onResultadoPendiente?: (resultado: PosScanResult) => void | Promise<void>,
  ): Promise<PosScanResult> {
    try {
      const foto = await Camera.getPhoto({
        source: CameraSource.Camera,
        resultType: CameraResultType.Uri,
        quality: 85,
        webUseInput: true,
      });

      const preview = foto.webPath || foto.path;
      if (preview) {
        return this.decodificarFotoWeb(preview);
      }
      return { codigo: null };
    } catch (camError: unknown) {
      const msg = camError instanceof Error ? camError.message.toLowerCase() : String(camError).toLowerCase();
      if (msg.includes('cancel')) return { codigo: null };

      // Fallback a selector de archivo de cámara web directo
      this.abrirInputCamaraWeb(onResultadoPendiente);
      return { codigo: null };
    }
  }

  private abrirInputCamaraWeb(onResultadoPendiente?: (resultado: PosScanResult) => void | Promise<void>): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const preview = URL.createObjectURL(file);
      const resultado = await this.decodificarFotoWeb(preview);
      URL.revokeObjectURL(preview);
      await onResultadoPendiente?.(resultado);
    };
    input.click();
  }

  private async decodificarFotoWeb(imageSrc: string): Promise<PosScanResult> {
    const detectorCtor = (
      window as unknown as {
        BarcodeDetector?: new () => { detect: (img: HTMLImageElement) => Promise<Array<{ rawValue?: string }>> };
      }
    ).BarcodeDetector;
    if (typeof detectorCtor !== 'undefined') {
      try {
        const img = new Image();
        img.src = imageSrc;
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
        const detector = new detectorCtor();
        const detectados = await detector.detect(img);
        if (detectados.length > 0 && detectados[0].rawValue) {
          await this.scanFeedback.feedbackLecturaCorrecta();
          return { codigo: detectados[0].rawValue.trim() };
        }
      } catch (e) {
        console.warn('Fallo detección de código en web:', e);
      }
    }
    return {
      codigo: null,
      aviso: 'Foto capturada. Puedes escribir o confirmar el código en la barra de búsqueda.',
    };
  }
}
