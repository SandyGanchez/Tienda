import { TestBed } from '@angular/core/testing';
import { EmpleadoSesion } from '../../models/auth';
import { CredencialKdf, CredentialVerifier, PBKDF2_ALGORITMO } from './credential-verifier.interface';
import { SqliteAuthRepository } from '../sqlite/sqlite-auth.repository';
import { SqliteDatabaseService } from '../sqlite/sqlite-database.service';
import { CREDENTIAL_VERIFIER } from '../tokens';

describe('SqliteAuthRepository', () => {
  const credencial: CredencialKdf = {
    algoritmo: PBKDF2_ALGORITMO,
    version: 1,
    iteraciones: 210_000,
    saltHex: 'aa'.repeat(16),
    hashHex: 'bb'.repeat(32),
  };
  const empleado: EmpleadoSesion = {
    id: '2',
    idEmp: 2,
    nombre: 'Ana Ruiz',
    nombreEmp: 'Ana',
    apellidoPatEmp: 'Ruiz',
    apellidoMatEmp: null,
    correo: 'ana@tienda.com',
    telefono: null,
    fechaIngreso: null,
    fotoPerfil: null,
    cargoId: '2',
    cargo: 'CAJERO',
    sucursalId: '1',
    idSuc: 1,
    nombreSuc: 'Central',
    estadoEmp: true,
  };

  let repo: SqliteAuthRepository;
  let runMock: jasmine.Spy;
  let queryMock: jasmine.Spy;
  let derivarSpy: jasmine.Spy;
  let verificarSpy: jasmine.Spy;
  let verifier: CredentialVerifier;

  beforeEach(() => {
    runMock = jasmine.createSpy('run').and.returnValue(Promise.resolve({}));
    queryMock = jasmine.createSpy('query');
    derivarSpy = jasmine.createSpy('derivar').and.returnValue(Promise.resolve(credencial));
    verificarSpy = jasmine.createSpy('verificar').and.returnValue(Promise.resolve(true));
    verifier = {
      derivar: derivarSpy,
      verificar: verificarSpy,
      requiereRehash: jasmine.createSpy('requiereRehash').and.returnValue(false),
    };

    TestBed.configureTestingModule({
      providers: [
        SqliteAuthRepository,
        {
          provide: SqliteDatabaseService,
          useValue: {
            disponible: true,
            getDB: jasmine.createSpy('getDB').and.returnValue(Promise.resolve({ run: runMock, query: queryMock })),
          },
        },
        { provide: CREDENTIAL_VERIFIER, useValue: verifier },
      ],
    });
    repo = TestBed.inject(SqliteAuthRepository);
  });

  it('guarda la credencial derivada con KDF y nunca la contraseña en claro en SQL', async () => {
    await repo.guardarUsuarioOffline(empleado, 'Secreta-2026!');

    expect(derivarSpy).toHaveBeenCalledWith('Secreta-2026!');
    const [sql, params] = runMock.calls.mostRecent().args as [string, unknown[]];
    expect(sql).toContain('kdfSaltHex');
    expect(sql).not.toContain('contrasenaHash');
    expect(params).not.toContain('Secreta-2026!');
    expect(params).toContain(credencial.saltHex);
    expect(params).toContain(credencial.hashHex);
  });

  it('verifica la contraseña contra la credencial KDF y devuelve la sesión del empleado', async () => {
    queryMock.and.returnValue(
      Promise.resolve({
        values: [
          {
            correo: 'ana@tienda.com',
            idEmp: '2',
            nombre: 'Ana',
            apellidoPat: 'Ruiz',
            apellidoMat: null,
            cargo: 'CAJERO',
            idSuc: '1',
            nombreSuc: 'Central',
            activo: 1,
            kdfAlgoritmo: credencial.algoritmo,
            kdfVersion: credencial.version,
            kdfIteraciones: credencial.iteraciones,
            kdfSaltHex: credencial.saltHex,
            kdfHashHex: credencial.hashHex,
          },
        ],
      }),
    );

    const sesion = await repo.verificarUsuarioOffline('ANA@TIENDA.COM ', 'Secreta-2026!');

    expect(verificarSpy).toHaveBeenCalledWith('Secreta-2026!', credencial);
    expect(sesion?.correo).toBe('ana@tienda.com');
    expect(sesion?.cargo).toBe('CAJERO');
    expect(sesion?.id).toBe('2');
    expect(sesion?.estadoEmp).toBe(true);
  });

  it('rechaza contraseña incorrecta, roles no autorizados y filas legacy sin KDF', async () => {
    queryMock.and.returnValue(
      Promise.resolve({
        values: [
          {
            correo: 'ana@tienda.com',
            idEmp: '2',
            nombre: 'Ana',
            cargo: 'CAJERO',
            idSuc: '1',
            nombreSuc: 'Central',
            activo: 1,
            kdfAlgoritmo: credencial.algoritmo,
            kdfVersion: credencial.version,
            kdfIteraciones: credencial.iteraciones,
            kdfSaltHex: credencial.saltHex,
            kdfHashHex: credencial.hashHex,
          },
        ],
      }),
    );
    verificarSpy.and.returnValue(Promise.resolve(false));
    expect(await repo.verificarUsuarioOffline('ana@tienda.com', 'incorrecta')).toBeNull();

    queryMock.and.returnValue(
      Promise.resolve({
        values: [{ correo: 'x@tienda.com', idEmp: '9', nombre: 'X', cargo: 'LIMPIEZA', idSuc: '1', nombreSuc: 'C' }],
      }),
    );
    expect(await repo.verificarUsuarioOffline('x@tienda.com', 'cualquiera')).toBeNull();
    expect(verificarSpy).toHaveBeenCalledTimes(1);
  });

  it('no permite login offline en instalación nueva ni con el admin sembrado antiguo', async () => {
    queryMock.and.returnValue(Promise.resolve({ values: [] }));
    expect(await repo.verificarUsuarioOffline('admin@tienda.com', 'admin1234')).toBeNull();
    expect(verificarSpy).not.toHaveBeenCalled();
  });

  it('rechaza guardar credencial offline sin rol autorizado o sin contraseña', async () => {
    await expectAsync(
      repo.guardarUsuarioOffline({ ...empleado, cargo: 'LIMPIEZA' as unknown as EmpleadoSesion['cargo'] }, 'x'),
    ).toBeRejected();
    await expectAsync(repo.guardarUsuarioOffline(empleado, '')).toBeRejected();
    expect(derivarSpy).not.toHaveBeenCalled();
  });
});
