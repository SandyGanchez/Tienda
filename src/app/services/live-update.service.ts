import { inject, Injectable } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { LocalNotifications } from '@capacitor/local-notifications';
import { ToastController } from '@ionic/angular';
import { BehaviorSubject } from 'rxjs';
import { environment } from '../../environments/environment';

export interface AppVersionManifest {
  version: string;
  url: string;
  mandatory?: boolean;
  notes?: string;
  apkVersion?: string;
  apkVersionCode?: number;
  apkUrl?: string;
  apkWebUrl?: string;
  requiereReinstalacion?: boolean;
  motivoReinstalacion?: string;
  permisosModificados?: string[];
  updatedAt?: string;
}

export interface LiveUpdateState {
  disponible: boolean;
  descargando: boolean;
  progreso: number; // 0 a 100
  completada: boolean;
  version: string | null;
  esWeb: boolean;
  descartado: boolean;
  error?: string | null;
  requiereReinstalacion: boolean;
  motivoReinstalacion?: string | null;
  permisosModificados?: string[];
  apkUrl?: string | null;
  apkWebUrl?: string | null;
  apkVersion?: string | null;
}

@Injectable({
  providedIn: 'root',
})
export class LiveUpdateService {
  private readonly toast = inject(ToastController);
  private comprobando = false;
  private localWebVersion: string | null = null;
  private intervalId: any = null;
  private readonly NOTIF_UPDATE_ID = 9999;

  private readonly estadoSubject = new BehaviorSubject<LiveUpdateState>({
    disponible: false,
    descargando: false,
    progreso: 0,
    completada: false,
    version: null,
    esWeb: !Capacitor.isNativePlatform(),
    descartado: false,
    error: null,
    requiereReinstalacion: false,
    motivoReinstalacion: null,
    permisosModificados: [],
    apkUrl: null,
    apkWebUrl: null,
    apkVersion: null,
  });

  readonly estado$ = this.estadoSubject.asObservable();

  get estadoActual(): LiveUpdateState {
    return this.estadoSubject.value;
  }

  async init(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      try {
        // 1. Notificar a Capacitor Updater que la app arrancó exitosamente
        await CapacitorUpdater.notifyAppReady();
      } catch (e) {
        console.warn('[LiveUpdate] Error al notificar app ready:', e);
      }

      // Crear canal de notificación para actualizaciones en Android
      try {
        await LocalNotifications.createChannel({
          id: 'actualizaciones_channel',
          name: 'Actualizaciones de la Aplicación',
          description: 'Progreso y estado de las actualizaciones automáticas',
          importance: 3,
          visibility: 1,
          vibration: false,
        });
      } catch {
        // Ignorar si no es soportado
      }

      // Escuchar si el usuario toca la notificación de actualización completa
      try {
        await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
          if (action.notification?.id === this.NOTIF_UPDATE_ID) {
            void this.aplicarActualizacion();
          }
        });
      } catch {
        // Ignorar
      }

      // 2. Verificar actualizaciones en segundo plano en arranque
      void this.verificarActualizaciones();

      // 3. Verificar cuando la app vuelve a primer plano (resume / switch de app)
      try {
        await App.addListener('appStateChange', (state) => {
          if (state.isActive) {
            void this.verificarActualizaciones();
          }
        });
      } catch (e) {
        console.warn('[LiveUpdate] Listener appStateChange no disponible:', e);
      }

      // 4. Chequeo periódico cada 15 minutos en dispositivo móvil
      if (typeof window !== 'undefined') {
        setInterval(
          () => {
            void this.verificarActualizaciones();
          },
          15 * 60 * 1000,
        );
      }
    } else {
      // 5. Monitor de versiones en entorno Web / Navegador
      await this.iniciarMonitorWeb();
    }
  }

  private async iniciarMonitorWeb(): Promise<void> {
    try {
      const manifest = await this.consultarManifest();
      if (manifest?.version) {
        this.localWebVersion = manifest.version;
      }
    } catch {
      // Silencioso en arranque inicial
    }

    if (typeof window !== 'undefined') {
      // Comprobar cada 5 minutos
      this.intervalId = setInterval(
        () => {
          void this.comprobarVersionWeb();
        },
        5 * 60 * 1000,
      );

      // Comprobar cuando el usuario regresa a la pestaña activa
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.comprobarVersionWeb();
        }
      });
    }
  }

  private async comprobarVersionWeb(): Promise<void> {
    if (!navigator.onLine || this.comprobando) return;
    this.comprobando = true;

    try {
      const manifest = await this.consultarManifest();
      if (!manifest?.version) return;

      if (!this.localWebVersion) {
        this.localWebVersion = manifest.version;
        return;
      }

      if (manifest.version !== this.localWebVersion) {
        console.log(`[LiveUpdate Web] Nueva versión disponible: ${manifest.version} (actual: ${this.localWebVersion})`);
        this.actualizarEstado({
          disponible: true,
          esWeb: true,
          version: manifest.version,
          descartado: false,
        });
      }
    } catch (e) {
      // Ignorar errores transitorios de red en el polling
    } finally {
      this.comprobando = false;
    }
  }

  async verificarActualizaciones(manual = false): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      if (manual) {
        await this.comprobarVersionWeb();
        if (!this.estadoActual.disponible) {
          await this.mostrarMensaje('La aplicación web ya está en la versión más reciente.');
        }
      }
      return;
    }

    if (this.comprobando) return;

    if (!navigator.onLine) {
      if (manual) {
        await this.mostrarMensaje('No hay conexión a internet para verificar actualizaciones.');
      }
      return;
    }

    this.comprobando = true;

    try {
      const manifest = await this.consultarManifest();
      if (!manifest?.version || !manifest?.url) {
        if (manual) await this.mostrarMensaje('No se encontraron actualizaciones disponibles.');
        return;
      }

      // 1. Blindaje de APK: Verificar si se requiere reinstalación del APK por permisos o cambios nativos
      try {
        const appInfo = await App.getInfo();
        const currentCode = Number(appInfo.build) || 1;
        const requiereReinstalacion =
          Boolean(manifest.requiereReinstalacion) ||
          Boolean(manifest.apkVersionCode && manifest.apkVersionCode > currentCode);

        if (requiereReinstalacion) {
          console.log(
            `[LiveUpdate] Reinstalación de APK requerida (Actual: v${appInfo.version} build ${currentCode}, Requerida: v${manifest.apkVersion || '1.0'} build ${manifest.apkVersionCode || currentCode}).`,
          );
          this.actualizarEstado({
            disponible: true,
            descargando: false,
            completada: false,
            requiereReinstalacion: true,
            motivoReinstalacion:
              manifest.motivoReinstalacion ||
              'Esta versión contiene cambios en los permisos y módulos del sistema Android que requieren reinstalar la aplicación.',
            permisosModificados: manifest.permisosModificados || [
              'Notificaciones del sistema y segundo plano',
              'Seguridad y biometría',
            ],
            apkUrl:
              manifest.apkUrl ||
              `${environment.CLOUDFRONT_URL || 'https://d1a6rub2w65qdc.cloudfront.net'}/downloads/tienda-donapaty.apk`,
            apkWebUrl: manifest.apkWebUrl || `${environment.CLOUDFRONT_URL || 'https://d1a6rub2w65qdc.cloudfront.net'}`,
            apkVersion: manifest.apkVersion || '1.0',
            descartado: false,
          });
          return;
        }
      } catch (errAppInfo) {
        console.warn('[LiveUpdate] Error verificando información de la app nativa:', errAppInfo);
      }

      // 2. Si no requiere reinstalación de APK, proceder con actualización OTA del bundle web
      const current = await CapacitorUpdater.current();
      const currentVersion = current.bundle?.version || '0.0.0';

      if (manifest.version === currentVersion) {
        if (manual) await this.mostrarMensaje('La aplicación ya está en la versión más reciente.');
        return;
      }

      if (this.estadoActual.completada && this.estadoActual.version === manifest.version) {
        if (manual) await this.mostrarMensaje('La actualización ya está descargada y lista para aplicar.');
        return;
      }

      console.log(
        `[LiveUpdate] Nueva versión detectada: ${manifest.version} (actual: ${currentVersion}). Iniciando descarga...`,
      );

      // Mostrar barra de progreso
      this.actualizarEstado({
        disponible: true,
        descargando: true,
        progreso: 0,
        version: manifest.version,
        esWeb: false,
        descartado: false,
        error: null,
        requiereReinstalacion: false,
      });

      void this.actualizarNotificacionProgreso(0, manifest.version);

      let downloadListener: any = null;
      let lastPercent = 0;

      try {
        downloadListener = await CapacitorUpdater.addListener('download', (state: any) => {
          const raw = Number(state?.percent);
          const percent = Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : 0;
          this.actualizarEstado({
            descargando: true,
            progreso: percent,
          });

          // Notificación en la barra de Android en tiempo real (cada 5% o al 100%)
          if (percent - lastPercent >= 5 || percent === 100) {
            lastPercent = percent;
            void this.actualizarNotificacionProgreso(percent, manifest.version);
          }
        });
      } catch (errListener) {
        console.warn('[LiveUpdate] Listener de progreso no disponible:', errListener);
      }

      try {
        const downloaded = await CapacitorUpdater.download({
          url: manifest.url,
          version: manifest.version,
        });

        // Configurar como siguiente bundle
        await CapacitorUpdater.next({ id: downloaded.id });
        console.log(`[LiveUpdate] Actualización ${manifest.version} descargada y lista para aplicar.`);

        void this.finalizarNotificacionProgreso(manifest.version);

        this.actualizarEstado({
          descargando: false,
          progreso: 100,
          completada: true,
          version: manifest.version,
        });

        if (manifest.mandatory) {
          const toast = await this.toast.create({
            message: 'Se aplicó una actualización crítica. Reiniciando la app...',
            duration: 2500,
            position: 'top',
            color: 'primary',
          });
          await toast.present();
          setTimeout(async () => {
            await CapacitorUpdater.reload();
          }, 2000);
        }
      } catch (downloadErr) {
        console.warn('[LiveUpdate] Error o interrupción al descargar paquete:', downloadErr);
        void this.cancelarNotificacionProgreso();
        this.actualizarEstado({
          descargando: false,
          error: 'La descarga no pudo completarse. Se reanudará al recuperar conexión.',
        });
        if (manual) {
          await this.mostrarMensaje('No se pudo completar la descarga de la actualización.');
        }
      } finally {
        if (downloadListener?.remove) {
          void downloadListener.remove();
        }
      }
    } catch (err: unknown) {
      console.warn('[LiveUpdate] No se pudo verificar la actualización:', err);
      if (manual) {
        await this.mostrarMensaje('No fue posible consultar actualizaciones en este momento.');
      }
    } finally {
      this.comprobando = false;
    }
  }

  async aplicarActualizacion(): Promise<void> {
    void this.cancelarNotificacionProgreso();

    if (this.estadoActual.esWeb) {
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
      return;
    }

    if (Capacitor.isNativePlatform()) {
      try {
        await CapacitorUpdater.reload();
      } catch (e) {
        console.warn('[LiveUpdate] Error al recargar app nativa:', e);
        if (typeof window !== 'undefined') {
          window.location.reload();
        }
      }
    }
  }

  descargarNuevoApk(): void {
    const url =
      this.estadoActual.apkUrl ||
      `${environment.CLOUDFRONT_URL || 'https://d1a6rub2w65qdc.cloudfront.net'}/downloads/tienda-donapaty.apk`;
    if (typeof window !== 'undefined') {
      window.open(url, '_system');
    }
  }

  abrirWeb(): void {
    const url = this.estadoActual.apkWebUrl || environment.CLOUDFRONT_URL || 'https://d1a6rub2w65qdc.cloudfront.net';
    if (typeof window !== 'undefined') {
      window.open(url, '_system');
    }
  }

  descartarAviso(): void {
    this.actualizarEstado({ descartado: true });
    void this.cancelarNotificacionProgreso();
  }

  private actualizarEstado(parcial: Partial<LiveUpdateState>): void {
    this.estadoSubject.next({
      ...this.estadoSubject.value,
      ...parcial,
    });
  }

  private async consultarManifest(): Promise<AppVersionManifest | null> {
    const cloudFront = environment.CLOUDFRONT_URL || 'https://d1a6rub2w65qdc.cloudfront.net';
    const manifestUrl = `${cloudFront}/updates/version.json?t=${Date.now()}`;

    // 1. En plataforma nativa móvil, usar CapacitorHttp para evadir bloqueos de CORS del WebView
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await CapacitorHttp.get({
          url: manifestUrl,
          headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
          connectTimeout: 8000,
          readTimeout: 8000,
        });

        if (res.status === 200 && res.data) {
          const data = typeof res.data === 'string' ? JSON.parse(res.data.replace(/^\uFEFF/, '').trim()) : res.data;
          return data as AppVersionManifest;
        }
      } catch (nativeHttpErr) {
        console.warn('[LiveUpdate] Error en CapacitorHttp nativo al consultar version.json:', nativeHttpErr);
      }
    }

    // 2. En Web o fallback, usar fetch estándar
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(manifestUrl, {
        signal: controller.signal,
        headers: { 'Cache-Control': 'no-cache' },
      });
      clearTimeout(timeoutId);

      if (!response.ok) return null;
      const rawText = await response.text();
      const cleaned = rawText.replace(/^\uFEFF/, '').trim();
      return JSON.parse(cleaned) as AppVersionManifest;
    } catch {
      clearTimeout(timeoutId);
      return null;
    }
  }

  private async actualizarNotificacionProgreso(progreso: number, version: string): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: this.NOTIF_UPDATE_ID,
            title: 'Actualizando Tienda Doña Paty',
            body: `Descargando actualización (v${version}): ${progreso}%`,
            ongoing: progreso < 100,
            autoCancel: progreso >= 100,
            channelId: 'actualizaciones_channel',
          },
        ],
      });
    } catch {
      // Ignorar fallos de notificaciones locales
    }
  }

  private async finalizarNotificacionProgreso(version: string): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: this.NOTIF_UPDATE_ID,
            title: '¡Actualización lista!',
            body: `Versión ${version} descargada con éxito. Toca para reiniciar.`,
            ongoing: false,
            autoCancel: true,
            channelId: 'actualizaciones_channel',
          },
        ],
      });
    } catch {
      // Silencioso
    }
  }

  private async cancelarNotificacionProgreso(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await LocalNotifications.cancel({
        notifications: [{ id: this.NOTIF_UPDATE_ID }],
      });
    } catch {
      // Silencioso
    }
  }

  private async mostrarMensaje(mensaje: string): Promise<void> {
    const toast = await this.toast.create({
      message: mensaje,
      duration: 3000,
      position: 'bottom',
    });
    await toast.present();
  }
}
