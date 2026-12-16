const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const JSZip = require('jszip');

const OTA_SIGNATURE_ALGORITHM = 'RSA-PSS-SHA256';

function leerVersionAndroid(rootDir) {
  let apkVersion = '1.0';
  let apkVersionCode = 1;

  const versionPropertiesPath = path.join(rootDir, 'android', 'version.properties');
  if (fs.existsSync(versionPropertiesPath)) {
    const contenido = fs.readFileSync(versionPropertiesPath, 'utf8');
    const lines = contenido.split(/\r?\n/);
    for (const line of lines) {
      const [rawKey, ...rest] = line.split('=');
      if (!rawKey || rest.length === 0) continue;
      const key = rawKey.trim();
      const value = rest.join('=').trim();
      if (key === 'VERSION_CODE' && /^\d+$/.test(value)) apkVersionCode = parseInt(value, 10);
      if (key === 'VERSION_NAME' && value) apkVersion = value;
    }
  } else {
    const buildGradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
    if (fs.existsSync(buildGradlePath)) {
      const gradleContent = fs.readFileSync(buildGradlePath, 'utf8');
      const codeMatch = gradleContent.match(/versionCode\s+(\d+)/);
      const nameMatch = gradleContent.match(/versionName\s+["']([^"']+)["']/);
      if (codeMatch) apkVersionCode = parseInt(codeMatch[1], 10);
      if (nameMatch) apkVersion = nameMatch[1];
    }
  }
  return { apkVersion, apkVersionCode };
}

function construirMensajeFirmaOta(manifest) {
  return [
    manifest.version,
    manifest.url,
    manifest.sha256,
    manifest.apkUrl || '',
    manifest.apkVersion || '',
    manifest.apkVersionCode === undefined || manifest.apkVersionCode === null ? '' : String(manifest.apkVersionCode),
    manifest.requiereReinstalacion ? '1' : '0',
    manifest.mandatory ? '1' : '0',
  ].join('|');
}

/**
 * Empaqueta la carpeta www/ en un archivo ZIP compatible con Capgo (@capgo/capacitor-updater)
 * y genera version.json firmado (RSA-PSS-SHA256) + sha256 del ZIP.
 */
async function packageOTA() {
  const rootDir = path.resolve(__dirname, '..');
  const wwwDir = path.join(rootDir, 'www');
  const updatesDir = path.join(wwwDir, 'updates');

  if (!fs.existsSync(wwwDir) || !fs.existsSync(path.join(wwwDir, 'index.html'))) {
    console.error('[OTA Packager] Error: no se encontró www/index.html compilado. Ejecuta `npm run build` primero.');
    process.exit(1);
  }

  const cloudFrontUrl = (process.env.CLOUDFRONT_URL || 'https://d1a6rub2w65qdc.cloudfront.net').replace(/\/+$/, '');
  let baseUrl;
  try {
    baseUrl = new URL(cloudFrontUrl);
  } catch {
    console.error(`[OTA Packager] Error: CLOUDFRONT_URL inválido: ${cloudFrontUrl}`);
    process.exit(1);
  }
  if (
    baseUrl.protocol !== 'https:' ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash ||
    baseUrl.pathname !== '/'
  ) {
    console.error(`[OTA Packager] Error: CLOUDFRONT_URL debe ser https://dominio sin ruta/query: ${cloudFrontUrl}`);
    process.exit(1);
  }

  const privateKeyPath =
    process.env.OTA_PRIVATE_KEY_PATH || path.join(rootDir, 'backups', 'keys', 'ota-private.pem');
  if (!fs.existsSync(privateKeyPath)) {
    console.error(
      `[OTA Packager] Error: no se encontró la llave privada OTA en ${privateKeyPath}.\n` +
        'Genera el par de llaves con: node scripts/generate-ota-keys.js\n' +
        'O define OTA_PRIVATE_KEY_PATH apuntando a la llave privada fuera del repo.',
    );
    process.exit(1);
  }
  const privateKey = fs.readFileSync(privateKeyPath, 'utf8');

  if (!fs.existsSync(updatesDir)) {
    fs.mkdirSync(updatesDir, { recursive: true });
  }

  // Limpiar bundles locales anteriores; el build de www/ es nuevo en cada despliegue.
  for (const archivo of fs.readdirSync(updatesDir)) {
    if (/^bundle-.*\.zip$/.test(archivo) || archivo === 'version.json') {
      fs.rmSync(path.join(updatesDir, archivo), { force: true });
    }
  }

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const version = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}.${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;

  const zipFileName = `bundle-${version}.zip`;
  const zipFilePath = path.join(updatesDir, zipFileName);

  console.log(`[OTA Packager] Empaquetando bundle OTA v${version}...`);

  const zip = new JSZip();
  function walk(currentDir) {
    const files = fs.readdirSync(currentDir);
    for (const file of files) {
      const fullPath = path.join(currentDir, file);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        if (file === 'updates' && currentDir === wwwDir) continue;
        walk(fullPath);
      } else {
        if (file.endsWith('.zip')) continue;
        const relativePath = path.relative(wwwDir, fullPath).replace(/\\/g, '/');
        zip.file(relativePath, fs.readFileSync(fullPath));
      }
    }
  }
  walk(wwwDir);

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  const sha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');
  fs.writeFileSync(zipFilePath, zipBuffer);
  const sizeMb = (zipBuffer.length / (1024 * 1024)).toFixed(2);
  console.log(`[OTA Packager] ZIP generado: ${zipFileName} (${sizeMb} MB) sha256=${sha256}`);

  const { apkVersion, apkVersionCode } = leerVersionAndroid(rootDir);

  const manifest = {
    version,
    url: `${cloudFrontUrl}/updates/${zipFileName}`,
    sha256,
    mandatory: process.env.OTA_MANDATORY === 'true',
    apkVersion: process.env.APK_VERSION || apkVersion,
    apkVersionCode: Number(process.env.APK_VERSION_CODE) || apkVersionCode,
    apkUrl: `${cloudFrontUrl}/downloads/tienda-donapaty.apk`,
    apkWebUrl: cloudFrontUrl,
    requiereReinstalacion: process.env.REQUIERE_REINSTALACION === 'true',
    motivoReinstalacion:
      process.env.MOTIVO_REINSTALACION ||
      'Se han actualizado permisos del sistema y componentes nativos de la aplicación.',
    permisosModificados: [
      'Notificaciones del sistema y segundo plano (POST_NOTIFICATIONS)',
      'Autenticación biométrica con huella digital (USE_BIOMETRIC)',
      'Escáner de código de barras por hardware',
    ],
    updatedAt: now.toISOString(),
    sizeBytes: zipBuffer.length,
    signatureAlgorithm: OTA_SIGNATURE_ALGORITHM,
  };

  const mensaje = construirMensajeFirmaOta(manifest);
  manifest.signature = crypto
    .sign('sha256', Buffer.from(mensaje, 'utf8'), {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    })
    .toString('base64');

  const manifestPath = path.join(updatesDir, 'version.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`[OTA Packager] Manifiesto firmado guardado en ${manifestPath}`);
  console.log(JSON.stringify(manifest, null, 2));

  return manifest;
}

if (require.main === module) {
  packageOTA().catch((err) => {
    console.error('[OTA Packager] Error inesperado:', err);
    process.exit(1);
  });
}

module.exports = { packageOTA, construirMensajeFirmaOta };
