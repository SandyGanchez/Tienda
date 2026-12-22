import { inject, Injectable } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { BehaviorSubject } from 'rxjs';
import { environment } from '../../environments/environment';
import { coincideChecksumSha256, verificarFirmaManifiestoOta, validarUrlsManifiestoOta } from './ota-signature';
import { LOCAL_NOTIFICATIONS } from './tokens';
import { ToastService } from '../shared/ui/toast.service';

export interface AppVersionManifest {
  version: string;
  url: string;
  sha256: string;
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
  sizeBytes?: number;
  signatureAlgorithm?: string;
  signature?: string;
}

interface OtaPendiente {
  id: string;
  version: string;
  sha256: string;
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
  private readonly toast = inject(ToastService);
  private readonly localNotifications = inject(LOCAL_NOTIFICATIONS);
  private comprobando = false;
  private localWebVersion: string | null = null;
  private intervalId: any = null;
  private readonly NOTIF_UPDATE_ID = 9999;
  private readonly PENDING_OTA_KEY = 'tienda.ota.pending';
  private readonly CLOUDFRONT_BASE = (environment.CLOUDFRONT_URL || 'https://d2vz6pdktjo40t.cloudfront.net').replace(
    /\/+$/,
    '',
  );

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

      // 1.1 Aplicar bundle OTA pendiente SOLO al arranque (antes de cualquier operación de usuario)
      const aplicandoPendiente = await this.aplicarPendienteAlArranque();
      if (aplicandoPendiente) return;

      // Crear canal de notificación para actualizaciones en Android
      try {
        await this.localNotifications.createChannel({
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
        await this.localNotifications.addListener('localNotificationActionPerformed', (action) => {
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
              `${environment.CLOUDFRONT_URL || 'https://d2vz6pdktjo40t.cloudfront.net'}/downloads/tienda-donapaty.apk`,
            apkWebUrl: manifest.apkWebUrl || `${environment.CLOUDFRONT_URL || 'https://d2vz6pdktjo40t.cloudfront.net'}`,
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
      const currentBundleId = current.bundle?.id || 'builtin';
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
          checksum: manifest.sha256,
        });

        if (!coincideChecksumSha256(downloaded.checksum, manifest.sha256)) {
          try {
            await CapacitorUpdater.delete({ id: downloaded.id });
          } catch {
            // Ignorar fallo de limpieza
          }
          throw new Error('El checksum del paquete descargado no coincide con el manifiesto firmado.');
        }

        // No se aplica ni recarga en medio de una sesión: se guarda como pendiente
        // y se activa en el próximo arranque en frío (ver aplicarPendienteAlArranque).
        await this.limpiarBundlesObsoletos(currentBundleId, downloaded.id);
        this.guardarPendiente({
          id: downloaded.id,
          version: manifest.version,
          sha256: manifest.sha256,
        });
        console.log(
          `[LiveUpdate] Actualización ${manifest.version} descargada y verificada; se aplicará al reiniciar.`,
        );

        void this.finalizarNotificacionProgreso(manifest.version);

        this.actualizarEstado({
          descargando: false,
          progreso: 100,
          completada: true,
          version: manifest.version,
        });

        await this.mostrarMensaje(
          manifest.mandatory
            ? 'Actualización crítica descargada. Se aplicará al cerrar y volver a abrir la app.'
            : 'Actualización descargada. Se aplicará al cerrar y volver a abrir la app.',
        );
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

    // En Android nunca recargamos en caliente: podría haber una venta o caja abierta.
    // El bundle pendiente se activa en el próximo arranque en frío.
    if (Capacitor.isNativePlatform()) {
      await this.mostrarMensaje('Cierra y vuelve a abrir la aplicación para aplicar la actualización.');
    }
  }

  private guardarPendiente(pendiente: OtaPendiente): void {
    try {
      localStorage.setItem(this.PENDING_OTA_KEY, JSON.stringify(pendiente));
    } catch {
      // Si no hay almacenamiento, el bundle quedará descargado pero no se aplicará al reinicio
    }
  }

  private leerPendiente(): OtaPendiente | null {
    try {
      const raw = localStorage.getItem(this.PENDING_OTA_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (
        typeof parsed['id'] !== 'string' ||
        !parsed['id'] ||
        typeof parsed['version'] !== 'string' ||
        !parsed['version'] ||
        typeof parsed['sha256'] !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(parsed['sha256'])
      ) {
        return null;
      }
      return { id: parsed['id'], version: parsed['version'], sha256: parsed['sha256'].toLowerCase() };
    } catch {
      return null;
    }
  }

  private limpiarPendiente(): void {
    try {
      localStorage.removeItem(this.PENDING_OTA_KEY);
    } catch {
      // Ignorar
    }
  }

  private async aplicarPendienteAlArranque(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    const pendiente = this.leerPendiente();
    if (!pendiente) return false;

    try {
      const listado = await CapacitorUpdater.list();
      const bundle = listado.bundles?.find((b) => b.id === pendiente.id);
      if (
        !bundle ||
        bundle.version !== pendiente.version ||
        bundle.status !== 'pending' ||
        !coincideChecksumSha256(bundle.checksum, pendiente.sha256)
      ) {
        console.warn('[LiveUpdate] Bundle OTA pendiente no encontrado o con checksum inválido; se descarta.');
        this.limpiarPendiente();
        return false;
      }

      const actual = await CapacitorUpdater.current();
      if (actual.bundle?.version === pendiente.version) {
        this.limpiarPendiente();
        return false;
      }

      console.log(`[LiveUpdate] Aplicando bundle OTA pendiente v${pendiente.version} en el arranque...`);
      this.limpiarPendiente();
      try {
        await CapacitorUpdater.set({ id: pendiente.id });
        return true;
      } catch (error) {
        console.warn('[LiveUpdate] No se pudo aplicar el bundle OTA pendiente:', error);
        this.guardarPendiente(pendiente);
        return false;
      }
    } catch (error) {
      console.warn('[LiveUpdate] Error comprobando bundle OTA pendiente:', error);
      return false;
    }
  }

  private async limpiarBundlesObsoletos(idActual: string, idConservar: string): Promise<void> {
    try {
      const listado = await CapacitorUpdater.list();
      for (const bundle of listado.bundles || []) {
        if (
          !bundle?.id ||
          bundle.id === idActual ||
          bundle.id === idConservar ||
          bundle.id === 'builtin' ||
          (bundle.status !== 'pending' && bundle.status !== 'error')
        ) {
          continue;
        }
        try {
          await CapacitorUpdater.delete({ id: bundle.id });
        } catch {
          // Un bundle activo/siguiente no se puede borrar; se ignora.
        }
      }
    } catch {
      // Limpieza oportunista: no bloquea la actualización.
    }
  }

  descargarNuevoApk(): void {
    const url =
      this.estadoActual.apkUrl ||
      `${environment.CLOUDFRONT_URL || 'https://d2vz6pdktjo40t.cloudfront.net'}/downloads/tienda-donapaty.apk`;
    if (typeof window !== 'undefined') {
      window.open(url, '_system');
    }
  }

  abrirWeb(): void {
    const url = this.estadoActual.apkWebUrl || environment.CLOUDFRONT_URL || 'https://d2vz6pdktjo40t.cloudfront.net';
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

  private async validarManifiesto(raw: unknown): Promise<AppVersionManifest | null> {
    if (!(await verificarFirmaManifiestoOta(raw))) {
      console.warn('[LiveUpdate] Manifiesto OTA rechazado: firma RSA-PSS o formato inválido.');
      return null;
    }
    const manifest = raw as AppVersionManifest;
    if (!validarUrlsManifiestoOta(manifest, this.CLOUDFRONT_BASE)) {
      console.warn('[LiveUpdate] Manifiesto OTA rechazado: URLs fuera del CloudFront configurado.');
      return null;
    }
    return manifest;
  }

  private async consultarManifest(): Promise<AppVersionManifest | null> {
    const manifestUrl = `${this.CLOUDFRONT_BASE}/updates/version.json?t=${Date.now()}`;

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
          const validado = await this.validarManifiesto(data);
          if (validado) return validado;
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
      const parsed: unknown = JSON.parse(cleaned);
      return await this.validarManifiesto(parsed);
    } catch {
      clearTimeout(timeoutId);
      return null;
    }
  }

  /**
   * Solo mostrar notificaciones locales de progreso si el usuario ya concedió
   * POST_NOTIFICATIONS. Nunca pedir permiso desde una descarga OTA automática:
   * @capacitor/local-notifications lo solicita implícitamente en schedule().
   */
  private async puedeMostrarNotificacionLocal(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      const permisos = await this.localNotifications.checkPermissions();
      return permisos.display === 'granted';
    } catch {
      return false;
    }
  }

  private async actualizarNotificacionProgreso(progreso: number, version: string): Promise<void> {
    if (!(await this.puedeMostrarNotificacionLocal())) return;
    try {
      await this.localNotifications.schedule({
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
    if (!(await this.puedeMostrarNotificacionLocal())) return;
    try {
      await this.localNotifications.schedule({
        notifications: [
          {
            id: this.NOTIF_UPDATE_ID,
            title: '¡Actualización lista!',
            body: `Versión ${version} verificada. Se aplicará al cerrar y volver a abrir la app.`,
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
      await this.localNotifications.cancel({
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
