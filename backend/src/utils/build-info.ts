declare const __BUILD_VERSION__: string | undefined;

function versionCompilada(): string {
  if (typeof __BUILD_VERSION__ === 'string') {
    const limpia = __BUILD_VERSION__.trim();
    if (limpia) return limpia;
  }
  return '';
}

/**
 * Versión real del build Lambda inyectada por `scripts/build-lambda.js` en tiempo
 * de compilación; en ejecución local/test usa APP_VERSION o un valor de desarrollo.
 */
export const BUILD_VERSION = versionCompilada() || process.env.APP_VERSION?.trim() || 'dev';
