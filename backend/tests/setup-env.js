/**
 * Entorno determinista para la suite de Jest.
 * Evita depender de `backend/.env` local, credenciales reales de AWS o perfiles locales.
 * Debe ejecutarse antes de que cualquier test importe `src/` (setupFiles de Jest).
 */
'use strict';

process.env.NODE_ENV = 'test';
process.env.PORT = process.env.PORT || '3000';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'https://test.example.com';
process.env.DEFAULT_SUCURSAL_ID = process.env.DEFAULT_SUCURSAL_ID || '1';

process.env.JWT_SECRET = 'test-jwt-secret-solo-para-pruebas-unitarias-1234567890';
process.env.HASHIDS_SALT = 'test-hashids-salt-solo-pruebas';

process.env.AWS_REGION = 'us-east-1';
process.env.AWS_ACCESS_KEY_ID = 'test-aws-access-key-id';
process.env.AWS_SECRET_ACCESS_KEY = 'test-aws-secret-access-key';
process.env.AWS_BUCKET_NAME = 'tienda-test-bucket';
process.env.UPLOADS_CDN_URL = 'https://cdn.test.example.com';
process.env.DYNAMODB_TABLE = 'tienda-test-table';

process.env.DYNAMODB_ACCESS_KEY_ID = 'test-dynamodb-access-key-id';
process.env.DYNAMODB_SECRET_ACCESS_KEY = 'test-dynamodb-secret-access-key';
// Falla rápido si algún test intenta tocar DynamoDB real por accidente.
process.env.DYNAMODB_ENDPOINT = 'http://127.0.0.1:1';
process.env.AWS_MAX_ATTEMPTS = '1';

process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
process.env.OPEN_FOOD_FACTS_USER_AGENT = 'TiendaTests/1.0 (test@example.com)';
