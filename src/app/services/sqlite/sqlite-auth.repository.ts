import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { EmpleadoSesion, esRolValido } from '../../models/auth';
import { CredentialVerifier, CredencialKdf, PBKDF2_ALGORITMO } from '../auth/credential-verifier.interface';
import { CREDENTIAL_VERIFIER } from '../tokens';
import { SqliteDatabaseService } from './sqlite-database.service';

/**
 * =========================================================================
 * Single Responsibility Principle (SRP) - SQLite Auth Repository
 * =========================================================================
 * Responsabilidad única: almacenar/verificar credenciales de empleados para
 * inicio de sesión offline usando un verificador KDF con salt (PBKDF2-SHA256).
 * Nunca guarda contraseñas en claro ni hashes sin salt, y nunca siembra
 * usuarios por defecto.
 */
@Injectable({
  providedIn: 'root',
})
export class SqliteAuthRepository {
  private readonly dbService = inject(SqliteDatabaseService);
  private readonly verifier = inject<CredentialVerifier>(CREDENTIAL_VERIFIER);

  get disponible(): boolean {
    return this.dbService.disponible;
  }

  async guardarUsuarioOffline(empleado: EmpleadoSesion, password: string): Promise<void> {
    if (!this.disponible || !empleado) return;

    const correo = String(empleado.correo || '')
      .trim()
      .toLowerCase();
    if (!correo) return;
    if (!esRolValido(empleado.cargo)) {
      throw new Error('No se puede guardar una credencial offline sin un rol autorizado');
    }
    if (typeof password !== 'string' || password.length === 0) {
      throw new Error('Se requiere contraseña para registrar la credencial offline');
    }

    const credencial = await this.verifier.derivar(password);
    const db = await this.dbService.getDB();
    const idEmp = String(empleado.idEmp ?? empleado.id ?? '');
    const idSuc = String(empleado.idSuc ?? environment.DEFAULT_SUCURSAL_ID);
    const ahora = new Date().toISOString();

    await db.run(
      `INSERT INTO usuarios_offline (
        correo, idEmp, nombre, apellidoPat, apellidoMat, cargo, idSuc, nombreSuc, activo,
        kdfAlgoritmo, kdfVersion, kdfIteraciones, kdfSaltHex, kdfHashHex, actualizadoEn
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(correo) DO UPDATE SET
        idEmp = excluded.idEmp,
        nombre = excluded.nombre,
        apellidoPat = excluded.apellidoPat,
        apellidoMat = excluded.apellidoMat,
        cargo = excluded.cargo,
        idSuc = excluded.idSuc,
        nombreSuc = excluded.nombreSuc,
        activo = 1,
        kdfAlgoritmo = excluded.kdfAlgoritmo,
        kdfVersion = excluded.kdfVersion,
        kdfIteraciones = excluded.kdfIteraciones,
        kdfSaltHex = excluded.kdfSaltHex,
        kdfHashHex = excluded.kdfHashHex,
        actualizadoEn = excluded.actualizadoEn`,
      [
        correo,
        idEmp,
        empleado.nombreEmp || empleado.nombre || 'Usuario',
        empleado.apellidoPatEmp || null,
        empleado.apellidoMatEmp || null,
        empleado.cargo,
        idSuc,
        empleado.nombreSuc || 'Sucursal',
        credencial.algoritmo,
        credencial.version,
        credencial.iteraciones,
        credencial.saltHex,
        credencial.hashHex,
        ahora,
      ],
    );
  }

  async verificarUsuarioOffline(correo: string, password: string): Promise<EmpleadoSesion | null> {
    if (!this.disponible) return null;
    const correoLimpio = correo.trim().toLowerCase();
    if (!correoLimpio || typeof password !== 'string' || password.length === 0) return null;

    const db = await this.dbService.getDB();
    const res = await db.query('SELECT * FROM usuarios_offline WHERE correo = ? AND activo = 1', [correoLimpio]);
    if (!res.values || res.values.length === 0) return null;

    const row = res.values[0] as Record<string, unknown>;
    if (!esRolValido(row['cargo'])) return null;

    const credencial: CredencialKdf = {
      algoritmo: (row['kdfAlgoritmo'] ?? '') as typeof PBKDF2_ALGORITMO,
      version: Number(row['kdfVersion']),
      iteraciones: Number(row['kdfIteraciones']),
      saltHex: String(row['kdfSaltHex'] ?? ''),
      hashHex: String(row['kdfHashHex'] ?? ''),
    };

    let valida = false;
    try {
      valida = await this.verifier.verificar(password, credencial);
    } catch {
      return null;
    }
    if (!valida) return null;

    const idEmp = String(row['idEmp']);
    const idSuc = String(row['idSuc']);
    return {
      id: idEmp,
      idEmp: /^\d+$/.test(idEmp) ? Number(idEmp) : idEmp,
      nombre: [row['nombre'], row['apellidoPat'], row['apellidoMat']].filter(Boolean).join(' '),
      nombreEmp: String(row['nombre'] ?? ''),
      apellidoPatEmp: (row['apellidoPat'] as string | null) ?? null,
      apellidoMatEmp: (row['apellidoMat'] as string | null) ?? null,
      correo: String(row['correo']),
      telefono: null,
      fechaIngreso: null,
      fotoPerfil: null,
      cargoId: '',
      idCargo: undefined,
      cargo: row['cargo'],
      sucursalId: idSuc,
      idSuc: /^\d+$/.test(idSuc) ? Number(idSuc) : idSuc,
      nombreSuc: (row['nombreSuc'] as string | null) ?? null,
      estadoEmp: true,
    };
  }
}
