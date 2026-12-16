import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.donapaty.tienda',
  appName: 'tienda',
  webDir: 'www',

  server: {
    androidScheme: 'https',
    cleartext: true
  },

  android: {
    allowMixedContent: true,
    webContentsDebuggingEnabled: true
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
      resetWhenUpdate: true
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#fff7fc'
    },
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false }
    }
  }
};

export default config;
