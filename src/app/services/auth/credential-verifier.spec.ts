import { PBKDF2_ALGORITMO } from './credential-verifier.interface';
import { PBKDF2_ITERACIONES, Pbkdf2Sha256CredentialVerifier } from './pbkdf2-credential-verifier';

describe('Pbkdf2Sha256CredentialVerifier', () => {
  const verifier = new Pbkdf2Sha256CredentialVerifier();

  it('deriva con salt aleatorio, itera el mínimo seguro y verifica la contraseña correcta', async () => {
    const c1 = await verifier.derivar('Clave-Segura-2026!');
    const c2 = await verifier.derivar('Clave-Segura-2026!');

    expect(c1.algoritmo).toBe(PBKDF2_ALGORITMO);
    expect(c1.version).toBe(1);
    expect(c1.iteraciones).toBe(PBKDF2_ITERACIONES);
    expect(c1.saltHex.length).toBe(32);
    expect(c1.hashHex.length).toBe(64);
    expect(c1.saltHex).not.toBe(c2.saltHex);
    expect(c1.hashHex).not.toBe(c2.hashHex);

    expect(await verifier.verificar('Clave-Segura-2026!', c1)).toBe(true);
    expect(await verifier.verificar('OtraClave', c1)).toBe(false);
    expect(verifier.requiereRehash(c1)).toBe(false);
  });

  it('rechaza credenciales legacy SHA-256 sin salt y parámetros débiles', async () => {
    const legacy = {
      algoritmo: 'SHA-256' as unknown as typeof PBKDF2_ALGORITMO,
      version: 0,
      iteraciones: 1,
      saltHex: '',
      hashHex: 'a'.repeat(64),
    };
    expect(await verifier.verificar('Clave-Segura-2026!', legacy)).toBe(false);
    expect(verifier.requiereRehash(legacy)).toBe(true);

    const debil = {
      algoritmo: PBKDF2_ALGORITMO,
      version: 1,
      iteraciones: PBKDF2_ITERACIONES - 1,
      saltHex: 'aa'.repeat(16),
      hashHex: 'bb'.repeat(32),
    };
    expect(verifier.requiereRehash(debil)).toBe(true);
  });

  it('rechaza contraseñas vacías o parámetros mal formados sin lanzar texto plano', async () => {
    await expectAsync(verifier.derivar('')).toBeRejected();
    const malformada = {
      algoritmo: PBKDF2_ALGORITMO,
      version: 1,
      iteraciones: PBKDF2_ITERACIONES,
      saltHex: 'no-es-hex',
      hashHex: 'zz',
    };
    expect(await verifier.verificar('Clave', malformada)).toBe(false);
  });

  it('es determinista con el mismo salt (verificación reproducible)', async () => {
    const salt = '00112233445566778899aabbccddeeff';
    const credencial = await verifier.derivar('Clave-Determinista', salt);
    expect(credencial.saltHex).toBe(salt);
    expect(await verifier.verificar('Clave-Determinista', credencial)).toBe(true);
  });
});
