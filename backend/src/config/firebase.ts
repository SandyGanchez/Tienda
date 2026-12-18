import { initializeApp, cert, App, ServiceAccount } from 'firebase-admin/app';
import { getMessaging as getAdminMessaging, Messaging } from 'firebase-admin/messaging';
import fs from 'fs';
import path from 'path';
import { logError, logInfo, logWarn } from '../utils/logger';

let firebaseApp: App | null = null;

export function getFirebaseAdmin(): App | null {
  if (firebaseApp) {
    return firebaseApp;
  }

  try {
    let credentialData: ServiceAccount | null = null;

    if (process.env.FCM_CREDENTIALS_JSON) {
      try {
        credentialData = JSON.parse(process.env.FCM_CREDENTIALS_JSON);
      } catch (err) {
        logWarn('fcm_credenciales_json_invalido', { error: err });
      }
    }

    if (!credentialData) {
      const credsPath = path.join(__dirname, 'fcm-credentials.json');
      if (fs.existsSync(credsPath)) {
        credentialData = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
      }
    }

    if (credentialData) {
      firebaseApp = initializeApp({
        credential: cert(credentialData),
        projectId: credentialData.projectId || 'donapaty',
      });
      logInfo('fcm_admin_inicializado');
      return firebaseApp;
    } else {
      return null;
    }
  } catch (error) {
    logError('fcm_admin_error_inicializacion', { error });
    return null;
  }
}

export function getMessaging(): Messaging | null {
  const app = getFirebaseAdmin();
  return app ? getAdminMessaging(app) : null;
}
