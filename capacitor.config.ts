import type { CapacitorConfig } from '@capacitor/cli';
import { OTA_PUBLIC_KEY_PKCS1_PEM } from './src/environments/ota-public-key';

// Seguro por defecto (producción). Solo con CAPACITOR_DEV=true se habilita HTTP local/debug.
const esDesarrollo = process.env['CAPACITOR_DEV'] === 'true';
// Hostname exclusivo del WebView Capacitor (no usar el dominio CloudFront: Capacitor
// intercepta ese host para servir assets locales y rompería /api e imágenes remotas).
// Debe coincidir con native_app_hostname de Terraform (allowlist CORS/S3).
const NATIVE_APP_HOSTNAME = process.env['CAPACITOR_SERVER_HOSTNAME'] || 'app.donapaty.local';

const config: CapacitorConfig = {
  appId: 'com.donapaty.tienda',
  appName: 'tienda',
  webDir: 'www',

  server: {
    androidScheme: 'https',
    cleartext: esDesarrollo,
    ...(esDesarrollo ? {} : { hostname: NATIVE_APP_HOSTNAME }),
  },

  android: {
    allowMixedContent: esDesarrollo,
    webContentsDebuggingEnabled: esDesarrollo,
  },
  plugins: {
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
