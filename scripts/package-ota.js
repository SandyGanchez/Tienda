const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');

/**
 * Empaqueta la carpeta www/ en un archivo ZIP compatible con Capgo (@capgo/capacitor-updater)
 * en Android, garantizando que:
 * 1. Todos los separadores de ruta dentro del ZIP usen estrictamente barras normales '/' (POSIX).
 * 2. index.html esté en la raíz del archivo ZIP.
 * 3. version.json se guarde en UTF-8 puro sin Byte Order Mark (BOM).
 */
async function packageOTA() {
  const rootDir = path.resolve(__dirname, '..');
  const wwwDir = path.join(rootDir, 'www');
  const updatesDir = path.join(wwwDir, 'updates');

  if (!fs.existsSync(wwwDir)) {
    console.error('[OTA Packager] Error: No se encontró la carpeta www/ compilada.');
    process.exit(1);
  }

  if (!fs.existsSync(updatesDir)) {
    fs.mkdirSync(updatesDir, { recursive: true });
  }

  // Generar número de versión en formato YYYYMMDD.HHmm
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const version = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.${pad(now.getHours())}${pad(now.getMinutes())}`;

  const cloudFrontUrl = process.env.CLOUDFRONT_URL || 'https://d1a6rub2w65qdc.cloudfront.net';
  const zipFileName = `bundle-${version}.zip`;
  const zipFilePath = path.join(updatesDir, zipFileName);

  console.log(`[OTA Packager] Empaquetando bundle OTA v${version}...`);

  const zip = new JSZip();

  function walk(currentDir) {
    const files = fs.readdirSync(currentDir);
    for (const file of files) {
      const fullPath = path.join(currentDir, file);
      const stat = fs.statSync(fullPath);

      // Omitir la carpeta updates y archivos zip/tmp
      if (stat.isDirectory()) {
        if (file === 'updates' && currentDir === wwwDir) {
          continue;
        }
        walk(fullPath);
      } else {
        if (file.endsWith('.zip')) continue;

        // CRÍTICO: Normalizar todas las rutas a forward-slash '/' (POSIX)
        const relativePath = path.relative(wwwDir, fullPath).replace(/\\/g, '/');
        const content = fs.readFileSync(fullPath);
        zip.file(relativePath, content);
      }
    }
  }

  walk(wwwDir);

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  fs.writeFileSync(zipFilePath, zipBuffer);
  const sizeMb = (zipBuffer.length / (1024 * 1024)).toFixed(2);
  console.log(`[OTA Packager] ZIP generado: ${zipFileName} (${sizeMb} MB) con rutas POSIX normalizadas.`);

  let apkVersion = '1.0';
  let apkVersionCode = 1;
  const buildGradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
  if (fs.existsSync(buildGradlePath)) {
    const gradleContent = fs.readFileSync(buildGradlePath, 'utf8');
    const codeMatch = gradleContent.match(/versionCode\s+(\d+)/);
    const nameMatch = gradleContent.match(/versionName\s+["']([^"']+)["']/);
    if (codeMatch) apkVersionCode = parseInt(codeMatch[1], 10);
    if (nameMatch) apkVersion = nameMatch[1];
  }

  // Generar version.json limpio (sin BOM) con blindaje para APK y permisos
  const manifest = {
    version: version,
    url: `${cloudFrontUrl}/updates/${zipFileName}`,
    mandatory: process.env.OTA_MANDATORY === 'true',
    apkVersion: process.env.APK_VERSION || apkVersion,
    apkVersionCode: Number(process.env.APK_VERSION_CODE) || apkVersionCode,
    apkUrl: `${cloudFrontUrl}/downloads/tienda-donapaty.apk`,
    apkWebUrl: cloudFrontUrl,
    requiereReinstalacion: process.env.REQUIERE_REINSTALACION === 'true',
    motivoReinstalacion: process.env.MOTIVO_REINSTALACION || 'Se han actualizado permisos del sistema y componentes nativos de la aplicación.',
    permisosModificados: [
      'Notificaciones del sistema y segundo plano (POST_NOTIFICATIONS)',
      'Autenticación biométrica con huella digital (USE_BIOMETRIC)',
      'Escáner de código de barras por hardware'
    ],
    updatedAt: now.toISOString(),
  };

  const manifestPath = path.join(updatesDir, 'version.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`[OTA Packager] Manifiesto guardado en ${manifestPath} (UTF-8 sin BOM):`);
  console.log(JSON.stringify(manifest, null, 2));

  return manifest;
}

if (require.main === module) {
  packageOTA().catch((err) => {
    console.error('[OTA Packager] Error inesperado:', err);
    process.exit(1);
  });
}

module.exports = { packageOTA };
