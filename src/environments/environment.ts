// This file can be replaced during build by using the `fileReplacements` array.
// `ng build` replaces `environment.ts` with `environment.prod.ts`.
// The list of file replacements can be found in `angular.json`.

export const environment = {
  production: false,
  API_BASE_URL: 'http://192.168.1.4:3000',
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

/*
 * For easier debugging in development mode, you can import the following file
 * to ignore zone related error stack frames such as `zone.run`, `zoneDelegate.invokeTask`.
 *
 * This import should be commented out in production mode because it will have a negative impact
 * on performance if an error is thrown.
 */
// import 'zone.js/plugins/zone-error';  // Included with Angular CLI.
