import { Capacitor } from '@capacitor/core';

/**
 * En producción:
 * - Web: base relativa `/api` en el mismo origen de CloudFront (sin CORS).
 * - Capacitor: URL absoluta a CloudFront `/api`; el WebView usa un origen
 *   nativo propio (`app.donapaty.local`, configurado en capacitor.config.ts)
 *   incluido en la allowlist CORS de API Gateway/Lambda y S3.
 * En desarrollo se mantiene el backend local de la red.
 */
const API_BASE_URL = Capacitor.isNativePlatform() ? 'https://d1a6rub2w65qdc.cloudfront.net/api' : '/api';

export const environment = {
  production: true,
  API_BASE_URL,
  CLOUDFRONT_URL: 'https://d1a6rub2w65qdc.cloudfront.net',
  DEFAULT_SUCURSAL_ID: 1,
  UPLOADS_CDN_URL: 'https://d1a6rub2w65qdc.cloudfront.net',
  GOOGLE_WEB_CLIENT_ID: '1021600656444-237n4efb7sifec7rnj80rk2ndro66t6d.apps.googleusercontent.com',
  FIREBASE_CONFIG: {
    apiKey: 'AIzaSyBLbxuoY0cR_MiFuxE82mV0QeLklpjLBj0',
    authDomain: 'donapaty-a8a8b.firebaseapp.com',
    projectId: 'donapaty',
    storageBucket: 'donapaty.firebasestorage.app',
    messagingSenderId: '1021600656444',
    appId: '1:1021600656444:web:6f978ceae0132304336739',
  },
  FIREBASE_VAPID_KEY: 'BLUl2PIFaZxhgAaxCsEoGpJrHzOEWHfQyeDG6c763HiWO8V-c23iAYnv6eYw2QmmGHnvMEmqVHcI1XzWdBShCoQ',
};
