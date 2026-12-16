import {
  coincideChecksumSha256,
  construirMensajeFirmaOta,
  esUrlPermitidaOta,
  OTA_SIGNATURE_ALGORITHM,
  validarFormatoManifiestoOta,
  validarUrlsManifiestoOta,
  verificarFirmaManifiestoOta,
} from './ota-signature';

/**
 * Fixture firmada con la llave privada OTA actual (RSA-PSS-SHA256).
 * Si se rota la llave (scripts/generate-ota-keys.js --force), regenerar esta firma.
 */
const MANIFIESTO_VALIDO = {
  version: '20261216.153000',
  url: 'https://d1a6rub2w65qdc.cloudfront.net/updates/bundle-20261216.153000.zip',
  sha256: 'a'.repeat(64),
  apkUrl: 'https://d1a6rub2w65qdc.cloudfront.net/downloads/tienda-donapaty.apk',
  apkVersion: '1.1.0',
  apkVersionCode: 2,
  requiereReinstalacion: false,
  mandatory: false,
  signatureAlgorithm: OTA_SIGNATURE_ALGORITHM,
  signature:
    'hsfauxlRnHwCsjTmDPTaq/9zaCMf6k2EJjdJl7pYSn6+wUKNYAXh3B/+aGridHGHTlythHFbfsNpLKbLWZAi4olNRSpBYmdTkfvo6r2Y/YizrIqzwavFW3JjT1c/lcAHTDUKx/Z0vRl+7JrK1W8uTHEd47lze6OFyQmAgS5M0tIwMaPT1sbtBDDBkKw35QSGHHb1cUhP1URYf09Kn6QKJIRTK/71iv9tVGos/3AawVfdxrhPUFG9PydGklGDpz4Mr9cAdsF/BTK2iA1qvm2fJoNL1fxikfzpfFVspg32X++jv2PQC/bsZsn90uokTfvZjtUlRDPg9xoC3urTMA/lnA==',
};

describe('OTA signature (RSA-PSS-SHA256)', () => {
  it('construye el mensaje canónico y valida el formato del manifiesto', () => {
    expect(construirMensajeFirmaOta(MANIFIESTO_VALIDO)).toBe(
      [
        MANIFIESTO_VALIDO.version,
        MANIFIESTO_VALIDO.url,
        MANIFIESTO_VALIDO.sha256,
        MANIFIESTO_VALIDO.apkUrl,
        MANIFIESTO_VALIDO.apkVersion,
        '2',
        '0',
        '0',
      ].join('|'),
    );
    expect(validarFormatoManifiestoOta(MANIFIESTO_VALIDO)).toBe(true);
  });

  it('acepta un manifiesto con firma válida de la llave pública embebida', async () => {
    expect(await verificarFirmaManifiestoOta(MANIFIESTO_VALIDO)).toBe(true);
  });

  it('rechaza manifiestos manipulados (versión, hash, url o campos apk)', async () => {
    expect(await verificarFirmaManifiestoOta({ ...MANIFIESTO_VALIDO, version: '20261216.153001' })).toBe(false);
    expect(await verificarFirmaManifiestoOta({ ...MANIFIESTO_VALIDO, sha256: 'b'.repeat(64) })).toBe(false);
    expect(
      await verificarFirmaManifiestoOta({ ...MANIFIESTO_VALIDO, url: 'http://d1a6rub2w65qdc.cloudfront.net/x.zip' }),
    ).toBe(false);
    expect(await verificarFirmaManifiestoOta({ ...MANIFIESTO_VALIDO, mandatory: true })).toBe(false);
    expect(await verificarFirmaManifiestoOta({ ...MANIFIESTO_VALIDO, apkUrl: 'https://evil.example/app.apk' })).toBe(
      false,
    );
  });

  it('rechaza manifiestos sin firma, con algoritmo distinto o sha256 inválido', async () => {
    const sinFirma = { ...MANIFIESTO_VALIDO, signature: undefined };
    expect(await verificarFirmaManifiestoOta(sinFirma)).toBe(false);
    expect(await verificarFirmaManifiestoOta({ ...MANIFIESTO_VALIDO, signatureAlgorithm: 'SHA-256' })).toBe(false);
    expect(await verificarFirmaManifiestoOta({ ...MANIFIESTO_VALIDO, sha256: 'abc' })).toBe(false);
    expect(await verificarFirmaManifiestoOta(null)).toBe(false);
  });

  it('solo acepta URLs HTTPS dentro del CloudFront configurado y sus rutas', () => {
    const base = 'https://d1a6rub2w65qdc.cloudfront.net';
    expect(validarUrlsManifiestoOta(MANIFIESTO_VALIDO, base)).toBe(true);
    expect(
      validarUrlsManifiestoOta({ ...MANIFIESTO_VALIDO, apkWebUrl: 'https://d1a6rub2w65qdc.cloudfront.net/' }, base),
    ).toBe(true);

    expect(
      validarUrlsManifiestoOta(
        { ...MANIFIESTO_VALIDO, url: 'https://d1a6rub2w65qdc.cloudfront.net.evil.com/updates/bundle.zip' },
        base,
      ),
    ).toBe(false);
    expect(
      validarUrlsManifiestoOta({ ...MANIFIESTO_VALIDO, url: 'https://evil.example/updates/bundle.zip' }, base),
    ).toBe(false);
    expect(
      validarUrlsManifiestoOta(
        { ...MANIFIESTO_VALIDO, url: 'https://d1a6rub2w65qdc.cloudfront.net/updates/../downloads/otro.apk' },
        base,
      ),
    ).toBe(false);
    expect(
      validarUrlsManifiestoOta(
        { ...MANIFIESTO_VALIDO, apkUrl: 'https://d1a6rub2w65qdc.cloudfront.net/updates/tienda.apk' },
        base,
      ),
    ).toBe(false);
    expect(validarUrlsManifiestoOta({ ...MANIFIESTO_VALIDO, apkWebUrl: 'https://evil.example/' }, base)).toBe(false);
    expect(
      validarUrlsManifiestoOta(
        { ...MANIFIESTO_VALIDO, apkWebUrl: 'https://d1a6rub2w65qdc.cloudfront.net/updates/version.json' },
        base,
      ),
    ).toBe(false);
  });

  it('esUrlPermitidaOta rechaza http, credenciales, query y prefijos engañosos', () => {
    const base = 'https://d1a6rub2w65qdc.cloudfront.net';
    expect(esUrlPermitidaOta('http://d1a6rub2w65qdc.cloudfront.net/updates/a.zip', base, '/updates/')).toBe(false);
    expect(esUrlPermitidaOta('https://user:pass@d1a6rub2w65qdc.cloudfront.net/updates/a.zip', base, '/updates/')).toBe(
      false,
    );
    expect(esUrlPermitidaOta('https://d1a6rub2w65qdc.cloudfront.net/updates/a.zip?x=1', base, '/updates/')).toBe(false);
    expect(esUrlPermitidaOta('https://d1a6rub2w65qdc.cloudfront.net.evil.com/updates/a.zip', base, '/updates/')).toBe(
      false,
    );
    expect(esUrlPermitidaOta('https://d1a6rub2w65qdc.cloudfront.net/', base, '/updates/')).toBe(false);
    expect(esUrlPermitidaOta('https://d1a6rub2w65qdc.cloudfront.net/', base, '/')).toBe(true);
  });

  it('rechaza un ZIP/checksum manipulado aunque cambie solo un carácter o el formato', () => {
    const sha = 'a'.repeat(64);
    expect(coincideChecksumSha256(sha, sha)).toBe(true);
    expect(coincideChecksumSha256('A'.repeat(64), sha)).toBe(true);
    expect(coincideChecksumSha256(`${'a'.repeat(63)}b`, sha)).toBe(false);
    expect(coincideChecksumSha256('', sha)).toBe(false);
    expect(coincideChecksumSha256(null, sha)).toBe(false);
    expect(coincideChecksumSha256(undefined, sha)).toBe(false);
    expect(coincideChecksumSha256(sha, `${'a'.repeat(63)}b`)).toBe(false);
    expect(coincideChecksumSha256(sha, `${sha}00`)).toBe(false);
    expect(coincideChecksumSha256(sha, 'a'.repeat(63))).toBe(false);
  });
});
