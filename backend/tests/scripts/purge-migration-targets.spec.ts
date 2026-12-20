const { parseArgs, validarArgs } = require('../../scripts/purge-migration-targets');

describe('purge-migration-targets (validaciones de seguridad)', () => {
  it('muestra ayuda con --help', () => {
    expect(validarArgs(parseArgs(['--help']))).toEqual({ help: true });
  });

  it('exige --expected-account de 12 dígitos', () => {
    expect(() => validarArgs(parseArgs(['--table', 'tienda-donapaty-table-production', '--dry-run']))).toThrow(
      /expected-account/,
    );
    expect(() =>
      validarArgs(parseArgs(['--expected-account', '123', '--table', 'tienda-donapaty-table-production', '--dry-run'])),
    ).toThrow(/expected-account/);
  });

  it('exige al menos --table o --uploads-bucket', () => {
    expect(() => validarArgs(parseArgs(['--expected-account', '111122223333', '--dry-run']))).toThrow(
      /--table <nombre> o --uploads-bucket/,
    );
  });

  it('exige --confirm para borrar y permite --dry-run sin confirmación', () => {
    const base = [
      '--expected-account',
      '111122223333',
      '--table',
      'tienda-donapaty-table-production',
      '--uploads-bucket',
      'tienda-donapaty-uploads-111122223333',
      '--profile',
      'tienda-new',
    ];
    expect(() => validarArgs(parseArgs(base))).toThrow(/--confirm/);

    const dryRun = validarArgs(parseArgs([...base, '--dry-run']));
    expect(dryRun).toMatchObject({
      help: false,
      profile: 'tienda-new',
      region: 'us-east-1',
      expectedAccount: '111122223333',
      table: 'tienda-donapaty-table-production',
      uploadsBucket: 'tienda-donapaty-uploads-111122223333',
      dryRun: true,
      confirm: false,
    });

    const confirm = validarArgs(parseArgs([...base, '--confirm']));
    expect(confirm).toMatchObject({ dryRun: false, confirm: true });
  });

  it('rechaza nombres de tabla o bucket inválidos', () => {
    expect(() => validarArgs(parseArgs(['--expected-account', '111122223333', '--table', 'x', '--dry-run']))).toThrow(
      /Nombre de tabla inválido/,
    );
    expect(() =>
      validarArgs(parseArgs(['--expected-account', '111122223333', '--uploads-bucket', 'Mayusculas', '--dry-run'])),
    ).toThrow(/Nombre de bucket inválido/);
  });
});
