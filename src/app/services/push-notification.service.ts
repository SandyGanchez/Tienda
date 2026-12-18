import { HttpClient } from '@angular/common/http';
import { inject, Injectable, Injector, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { ActionPerformed, PushNotificationSchema, Token } from '@capacitor/push-notifications';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { AUTH_SESSION_STORE, CLIENTE_SESSION_STORE, PUSH_NOTIFICATIONS } from './tokens';
import { ToastService } from '../shared/ui/toast.service';

@Injectable({
  providedIn: 'root',
})
export class PushNotificationService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly toast = inject(ToastService);
  private readonly authSession = inject(AUTH_SESSION_STORE);
  private readonly clienteSession = inject(CLIENTE_SESSION_STORE);
  private readonly zone = inject(NgZone);

  private readonly TOKEN_STORAGE_KEY = 'tienda.fcm.token';
  private fcmToken: string | null =
    typeof localStorage !== 'undefined' ? localStorage.getItem(this.TOKEN_STORAGE_KEY) : null;
  private plataforma: 'ANDROID' | 'WEB' = 'WEB';
  private inicializado = false;
  private inicializacionEnCurso: Promise<void> | null = null;
  private inicializacionEnCursoForzada = false;
  private sincronizacionTokenEnCurso: Promise<boolean> | null = null;
  private listenersAndroidRegistrados = false;
  private webListenerRegistrado = false;
  public ultimoError: string | null = null;
  public urlPendiente: string | null = null;

  private get push() {
    return this.injector.get(PUSH_NOTIFICATIONS);
  }

  consumirUrlPendiente(): string | null {
    const url = this.urlPendiente;
    this.urlPendiente = null;
    return url;
  }

  get tokenActual(): string | null {
    return this.fcmToken || (typeof localStorage !== 'undefined' ? localStorage.getItem(this.TOKEN_STORAGE_KEY) : null);
  }

  async inicializar(forzar = false): Promise<void> {
    while (this.inicializacionEnCurso) {
      if (!forzar || this.inicializacionEnCursoForzada) return this.inicializacionEnCurso;
      // Si había una comprobación pasiva en curso y el usuario pidió activar
      // notificaciones, esperar a que termine para ejecutar la solicitud real
      // de permiso en lugar de reutilizar la pasiva.
      await this.inicializacionEnCurso.catch(() => undefined);
    }
    if (this.inicializado && !forzar) return;
    this.inicializacionEnCursoForzada = forzar;
    this.inicializacionEnCurso = this.ejecutarInicializacion(forzar).finally(() => {
      this.inicializacionEnCurso = null;
      this.inicializacionEnCursoForzada = false;
    });
    return this.inicializacionEnCurso;
  }

  private async ejecutarInicializacion(forzar: boolean): Promise<void> {
    this.inicializado = true;
    this.ultimoError = null;
    if (Capacitor.isNativePlatform()) {
      this.plataforma = 'ANDROID';
      await this.inicializarAndroid(forzar);
    } else {
      this.plataforma = 'WEB';
      await this.inicializarWeb(forzar);
    }
  }

  /**
   * Inicialización nativa para Android vía @capacitor/push-notifications
   */
  private async inicializarAndroid(forzar: boolean): Promise<void> {
    try {
      let permStatus = await this.push.checkPermissions();

      if (permStatus.receive !== 'granted') {
        if (!forzar) {
          this.ultimoError = 'Activa las notificaciones desde tu perfil para recibir avisos.';
          return;
        }
        permStatus = await this.push.requestPermissions();
      }

      if (permStatus.receive !== 'granted') {
        this.ultimoError = 'No se otorgó el permiso de notificaciones.';
        console.warn('[FCM-Android] Permisos de notificaciones no otorgados por el usuario.');
        return;
      }

      // Crear canal de alta prioridad para pedidos
      await this.push.createChannel({
        id: 'pedidos_channel',
        name: 'Pedidos y Comprobantes',
        description: 'Actualizaciones de pedidos, pagos y entregas',
        importance: 5,
        visibility: 1,
        sound: 'default',
        vibration: true,
      });

      if (!this.listenersAndroidRegistrados) {
        // Escuchar registro exitoso del token
        await this.push.addListener('registration', (token: Token) => {
          this.fcmToken = token.value;
          if (typeof localStorage !== 'undefined') localStorage.setItem(this.TOKEN_STORAGE_KEY, token.value);
          void this.sincronizarTokenConBackend(token.value, 'ANDROID').catch(() => undefined);
        });

        // Escuchar errores de registro
        await this.push.addListener('registrationError', () => {
          console.warn('[FCM-Android] Error en registro de push.');
        });

        // Notificación recibida en primer plano (Foreground)
        await this.push.addListener('pushNotificationReceived', async (notification: PushNotificationSchema) => {
          const targetUrl = this.resolverUrlNotificacion(notification.data);
          await this.mostrarNotificacionEnApp(notification.title || 'DonaPaty', notification.body || '', targetUrl);
        });

        // Notificación tocada / abierta por el usuario (Background / Closed)
        await this.push.addListener('pushNotificationActionPerformed', (notification: ActionPerformed) => {
          const targetUrl = this.resolverUrlNotificacion(notification.notification?.data);
          this.navegarUrlNotificacion(targetUrl);
        });
        this.listenersAndroidRegistrados = true;
      }

      // Solicitar registro en Firebase
      await this.push.register();
    } catch (error) {
      console.warn('[FCM-Android] Error inicializando notificaciones push:', error);
    }
  }

  /**
   * Inicialización para Navegador Web vía Service Worker y Firebase Web SDK
   */
  private async inicializarWeb(forzar = false): Promise<void> {
    try {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        this.ultimoError = 'Este navegador no soporta notificaciones push.';
        console.warn('[FCM-Web]', this.ultimoError);
        return;
      }

      let permission = Notification.permission;
      if (permission === 'denied') {
        this.ultimoError =
          'Las notificaciones están bloqueadas en este navegador. Haz clic en el candado junto a la URL y permite las notificaciones.';
        console.warn('[FCM-Web]', this.ultimoError);
        return;
      }

      if (permission !== 'granted') {
        if (!forzar) {
          this.ultimoError = 'Activa las notificaciones desde tu perfil para recibir avisos.';
          return;
        }
        permission = await Notification.requestPermission();
      }

      if (permission !== 'granted') {
        this.ultimoError = 'Permiso de notificaciones no otorgado por el usuario.';
        console.warn('[FCM-Web]', this.ultimoError);
        return;
      }

      // Registrar el service worker en la raíz
      let swRegistration: ServiceWorkerRegistration;
      try {
        swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' });
      } catch (swErr: any) {
        this.ultimoError = `Error al registrar Service Worker: ${swErr?.message || swErr}`;
        console.warn('[FCM-Web] No se pudo registrar el Service Worker.');
        return;
      }

      // Asegurar que el Service Worker esté activo sin riesgo de cuelgue infinito
      if (swRegistration.installing || swRegistration.waiting) {
        await new Promise<void>((resolve) => {
          const sw = swRegistration.installing || swRegistration.waiting;
          if (!sw || sw.state === 'activated') return resolve();
          const onStateChange = () => {
            if (sw.state === 'activated') {
              sw.removeEventListener('statechange', onStateChange);
              resolve();
            }
          };
          sw.addEventListener('statechange', onStateChange);
          setTimeout(resolve, 3000);
        });
      }

      // Cargar dinámicamente el SDK modular de Firebase Web
      const { initializeApp, getApps } = await import('firebase/app');
      const { getMessaging, getToken, deleteToken, onMessage } = await import('firebase/messaging');

      const app = getApps().length === 0 ? initializeApp(environment.FIREBASE_CONFIG) : getApps()[0];
      const messaging = getMessaging(app);

      if (forzar) {
        try {
          await deleteToken(messaging);
          this.fcmToken = null;
          if (typeof localStorage !== 'undefined') localStorage.removeItem(this.TOKEN_STORAGE_KEY);
        } catch {
          this.ultimoError = 'No se pudo invalidar el token de notificación anterior.';
        }
      }

      const vapidKey = environment.FIREBASE_VAPID_KEY || undefined;
      const currentToken = await getToken(messaging, {
        serviceWorkerRegistration: swRegistration,
        ...(vapidKey ? { vapidKey } : {}),
      });

      if (currentToken) {
        this.fcmToken = currentToken;
        this.ultimoError = null;
        if (typeof localStorage !== 'undefined') localStorage.setItem(this.TOKEN_STORAGE_KEY, currentToken);
        await this.sincronizarTokenConBackend(currentToken, 'WEB');
      } else {
        this.ultimoError = 'El navegador no devolvió un token de notificación válido.';
      }

      // Escuchar mensajes en primer plano en la pestaña del navegador (una sola vez)
      if (!this.webListenerRegistrado) {
        onMessage(messaging, (payload) => {
          const data = payload.data as Record<string, string> | undefined;
          const title = payload.notification?.title || data?.['title'] || 'DonaPaty';
          const body = payload.notification?.body || data?.['body'] || '';
          const targetUrl = this.resolverUrlNotificacion(data || (payload.fcmOptions as any));
          void this.mostrarNotificacionEnApp(title, body, targetUrl);
        });
        this.webListenerRegistrado = true;
      }
    } catch (error: any) {
      const rawMsg = error?.message || String(error);
      const isBrave =
        Boolean((navigator as any).brave && typeof (navigator as any).brave.isBrave === 'function') ||
        navigator.userAgent.toLowerCase().includes('brave');

      if (isBrave || rawMsg.includes('push service error') || rawMsg.includes('token-subscribe-failed')) {
        this.ultimoError =
          'Brave bloquea notificaciones push por defecto. Entra a brave://settings/privacy, activa "Usar los servicios de Google para la mensajería push" y reinicia Brave.';
      } else {
        this.ultimoError = `Error al registrar push web: ${rawMsg}`;
      }
      console.warn('[FCM-Web] No se pudo inicializar las notificaciones push.');
    }
  }

  /**
   * Resuelve y normaliza la URL de destino de una notificación
   */
  public resolverUrlNotificacion(data?: Record<string, any> | null): string {
    const esEmpleado = Boolean(this.authSession?.token);

    if (!data) {
      return esEmpleado ? '/pedidos-online' : '/mis-pedidos';
    }

    let url = data['url'] || data['link'] || '';

    // Si viene la ruta antigua errónea '/pedidos-admin', mapearla a '/pedidos-online'
    if (url.startsWith('/pedidos-admin')) {
      url = url.replace('/pedidos-admin', '/pedidos-online');
    }

    const idPedido = data['idPedido'];

    if (idPedido) {
      if (!url || url === '/mis-pedidos' || url === '/pedidos-online') {
        url = esEmpleado ? `/pedidos-online/${idPedido}` : `/mis-pedidos/${idPedido}`;
      }
    }

    if (!url) {
      url = esEmpleado ? '/pedidos-online' : '/mis-pedidos';
    }

    return url;
  }

  /**
   * Navega de forma segura a una URL garantizando ejecución dentro de NgZone
   */
  public navegarUrlNotificacion(url: string): void {
    if (!url) return;
    this.urlPendiente = url;
    this.zone.run(() => {
      if (this.router.url === url) {
        void this.router.navigateByUrl('/', { skipLocationChange: true }).then(() => {
          void this.router.navigateByUrl(url);
        });
      } else {
        void this.router.navigateByUrl(url);
      }
    });
  }

  /**
   * Muestra un Toast interactivo si la app está en primer plano
   */
  private async mostrarNotificacionEnApp(titulo: string, cuerpo: string, url?: string): Promise<void> {
    this.zone.run(async () => {
      const toast = await this.toast.create({
        header: titulo,
        message: cuerpo,
        position: 'top',
        duration: 6000,
        color: 'primary',
        buttons: [
          {
            text: 'Ver',
            handler: () => {
              if (url) this.navegarUrlNotificacion(url);
            },
          },
          {
            text: 'Cerrar',
            role: 'cancel',
          },
        ],
      });
      await toast.present();
    });
  }

  /**
   * Envía el token al backend de AWS si el usuario está autenticado
   */
  sincronizarTokenConBackend(
    token = this.fcmToken ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem(this.TOKEN_STORAGE_KEY) : null),
    plataforma = this.plataforma,
  ): Promise<boolean> {
    if (this.sincronizacionTokenEnCurso) return this.sincronizacionTokenEnCurso;
    this.sincronizacionTokenEnCurso = this.ejecutarSincronizacionToken(token, plataforma).finally(() => {
      this.sincronizacionTokenEnCurso = null;
    });
    return this.sincronizacionTokenEnCurso;
  }

  private async ejecutarSincronizacionToken(token: string | null, plataforma: string): Promise<boolean> {
    if (!token) return false;
    this.fcmToken = token;
    if (typeof localStorage !== 'undefined') localStorage.setItem(this.TOKEN_STORAGE_KEY, token);

    const tokenAuth = this.clienteSession?.token || this.authSession?.token;
    if (!tokenAuth) {
      return false;
    }

    try {
      const url = `${environment.API_BASE_URL}/notificaciones/token`;
      const dispositivo = Capacitor.isNativePlatform() ? 'Android Device' : navigator.userAgent.slice(0, 80);

      await firstValueFrom(
        this.http.post(url, {
          token,
          plataforma,
          dispositivo,
        }),
      );
      return true;
    } catch (e: any) {
      console.warn('[FCM] Error sincronizando token con el backend.');
      throw e;
    }
  }

  /**
   * Elimina el token del backend al cerrar sesión
   */
  async desregistrarToken(): Promise<void> {
    const token =
      this.fcmToken || (typeof localStorage !== 'undefined' ? localStorage.getItem(this.TOKEN_STORAGE_KEY) : null);
    if (!token) return;

    try {
      const url = `${environment.API_BASE_URL}/notificaciones/token/${encodeURIComponent(token)}`;
      await firstValueFrom(this.http.delete(url));
    } catch (e) {
      console.warn('[FCM] Error eliminando token en logout.');
    } finally {
      this.fcmToken = null;
      if (typeof localStorage !== 'undefined') localStorage.removeItem(this.TOKEN_STORAGE_KEY);
    }
  }

  /**
   * Dispara una notificación de prueba para el usuario actual
   */
  async enviarNotificacionPrueba(): Promise<{ exitosos: number; message: string }> {
    try {
      const url = `${environment.API_BASE_URL}/notificaciones/test`;
      const res: any = await firstValueFrom(this.http.post(url, {}));
      const mensaje = res?.message || 'Prueba enviada';
      return { exitosos: res?.exitosos ?? 0, message: mensaje };
    } catch (err: any) {
      const msg = err?.error?.message || err?.message || 'Error al enviar prueba';
      throw new Error(msg);
    }
  }
}
