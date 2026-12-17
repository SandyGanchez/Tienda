import type { CapacitorConfig } from '@capacitor/cli';
import { OTA_PUBLIC_KEY_PKCS1_PEM } from './src/environments/ota-public-key';

// Seguro por defecto (producción). Solo con CAPACITOR_DEV=true se habilita HTTP local/debug.
const esDesarrollo = process.env['CAPACITOR_DEV'] === 'true';
// Mismo origen que CloudFront en release para que /api sea same-origin; validar en dispositivo.
const CLOUDFRONT_HOST_RELEASE = process.env['CAPACITOR_SERVER_HOSTNAME'] || 'd1a6rub2w65qdc.cloudfront.net';
// Fallback solo si el WebView intercepta /api/* en la validación real con dispositivo.
const usarCapacitorHttp = process.env['CAPACITOR_HTTP'] === 'true';

const config: CapacitorConfig = {
  appId: 'com.donapaty.tienda',
  appName: 'tienda',
  webDir: 'www',

  server: {
    androidScheme: 'https',
    cleartext: esDesarrollo,
    ...(esDesarrollo ? {} : { hostname: CLOUDFRONT_HOST_RELEASE }),
  },

  android: {
    allowMixedContent: esDesarrollo,
    webContentsDebuggingEnabled: esDesarrollo,
  },
  plugins: {
    ...(usarCapacitorHttp ? { CapacitorHttp: { enabled: true } } : {}),
    CapacitorSQLite: {
      androidIsEncryption: true,
      iosIsEncryption: true,
      androidBiometric: {
        biometricAuth: false,
        biometricTitle: 'Acceso a base de datos',
        biometricSubTitle: 'Confirma tu identidad',
      },
      iosBiometric: {
        biometricAuth: false,
        biometricTitle: 'Acceso a base de datos',
      },
    },
    CapacitorUpdater: {
      autoUpdate: false,
      resetWhenUpdate: true,
      // Clave pública PKCS#1: obliga a que cada descarga OTA incluya checksum SHA-256 válido.
      publicKey: OTA_PUBLIC_KEY_PKCS1_PEM,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#fff7fc',
    },
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
    },
  },
};

export default config;
