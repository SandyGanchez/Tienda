// src/firebase-messaging-sw.js
/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-messaging-compat.js');

const firebaseConfig = {
  apiKey: "AIzaSyBLbxuoY0cR_MiFuxE82mV0QeLklpjLBj0",
  authDomain: "donapaty-a8a8b.firebaseapp.com",
  projectId: "donapaty",
  storageBucket: "donapaty.firebasestorage.app",
  messagingSenderId: "1021600656444",
  appId: "1:1021600656444:web:6f978ceae0132304336739"
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Mensaje recibido en segundo plano:', payload);

  // Si el mensaje ya incluye bloque 'notification', el SDK compat de Firebase lo muestra automáticamente.
  // Solo mostramos notificación manualmente si es un payload exclusivo de datos para evitar notificaciones duplicadas.
  if (payload.notification) {
    return;
  }

  const rawUrl = payload.data?.url || payload.data?.link || payload.fcmOptions?.link || '/';
  const notificationTitle = payload.data?.title || 'DonaPaty';
  const notificationOptions = {
    body: payload.data?.body || 'Tienes una nueva actualización en tu pedido.',
    icon: '/assets/icon/favicon.png',
    badge: '/assets/icon/favicon.png',
    data: {
      url: rawUrl,
      ...payload.data
    }
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const notifData = event.notification?.data || {};
  const fcmMsg = notifData.FCM_MSG || {};
  const fcmData = fcmMsg.data || fcmMsg.notification?.data || {};

  const rawUrl =
    notifData.url ||
    notifData.link ||
    fcmData.url ||
    fcmData.link ||
    fcmMsg.fcmOptions?.link ||
    fcmMsg.notification?.click_action ||
    '/';

  let targetUrl = self.location.origin;
  try {
    targetUrl = new URL(rawUrl, self.location.origin).href;
  } catch (e) {
    targetUrl = self.location.origin;
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if ('focus' in client) {
          try {
            await client.focus();
            if ('navigate' in client) {
              return await client.navigate(targetUrl);
            }
            return;
          } catch (e) {
            console.warn('[firebase-messaging-sw.js] Error navegando ventana existente:', e);
          }
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
