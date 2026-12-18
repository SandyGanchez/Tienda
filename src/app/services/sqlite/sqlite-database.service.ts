import { Injectable } from '@angular/core';
import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Capacitor } from '@capacitor/core';

export const SQLITE_DB_NAME = 'tiendaDB';
export const SQLITE_SCHEMA_VERSION = 2;

/**
 * Decide el modo de apertura SQLCipher:
 * - DB inexistente: se crea cifrada ('secret').
 * - DB existente ya cifrada: se abre con la passphrase almacenada ('secret').
 * - DB existente en claro: se migra cifrándola al abrir ('encryption').
 */
export function modoAperturaSqlite(existeBaseDatos: boolean, estaCifrada: boolean): 'secret' | 'encryption' {
  if (!existeBaseDatos) return 'secret';
  return estaCifrada ? 'secret' : 'encryption';
}

/**
 * =========================================================================
 * Single Responsibility Principle (SRP) - SQLite Database Manager
 * =========================================================================
 * Responsabilidad única: ciclo de vida de la conexión SQLite cifrada
 * (SQLCipher), custodia de la passphrase en el almacén seguro del plugin
 * (EncryptedSharedPreferences/Keystore en Android) y migraciones versionadas
 * con PRAGMA user_version.
 */
@Injectable({
  providedIn: 'root',
})
export class SqliteDatabaseService {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private db?: SQLiteDBConnection;
  private initPromise?: Promise<void>;

  readonly disponible = Capacitor.isNativePlatform();

  initDB(): Promise<void> {
    if (!this.disponible) return Promise.resolve();
    if (!this.initPromise) {
      this.initPromise = this.inicializarDB().catch((error: unknown) => {
        this.initPromise = undefined;
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`No se pudo inicializar SQLite: ${message}`);
      });
    }

    return this.initPromise;
  }

  async getDB(): Promise<SQLiteDBConnection> {
    await this.initDB();
    return this.obtenerDBInicializada();
  }

  obtenerDBInicializada(): SQLiteDBConnection {
    if (!this.db) {
      throw new Error('SQLite no está inicializada');
    }
    return this.db;
  }

  private async inicializarDB(): Promise<void> {
    // Limpia conexiones nativas huérfanas si el WebView se recargó (p. ej. tras aplicar OTA).
    await this.sqlite.checkConnectionsConsistency();
    const modo = await this.prepararCifradoYModo();
    this.db = await this.sqlite.createConnection(SQLITE_DB_NAME, true, modo, 1, false);
    await this.db.open();
    await this.aplicarMigraciones(this.db);
  }

  /**
   * - Genera y guarda en el almacén seguro del plugin una passphrase aleatoria
   *   de 256 bits si aún no existe (nunca en localStorage ni en código).
   * - Devuelve el modo de apertura:
   *   - 'secret': DB nueva o ya cifrada con la passphrase almacenada.
   *   - 'encryption': DB plana existente que se migra a SQLCipher en el open.
   */
  private async prepararCifradoYModo(): Promise<'secret' | 'encryption'> {
    const secreto = await this.sqlite.isSecretStored();
    if (!secreto.result) {
      const passphrase = this.generarPassphrase();
      await this.sqlite.setEncryptionSecret(passphrase);
    }

    let existe = true;
    let cifrada = false;
    try {
      const res = await this.sqlite.isDatabaseEncrypted(SQLITE_DB_NAME);
      cifrada = Boolean(res.result);
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : String(error);
      if (/does not exist|no existe/i.test(mensaje)) {
        existe = false;
        cifrada = false;
      } else {
        throw error;
      }
    }

    return modoAperturaSqlite(existe, cifrada);
  }

  private generarPassphrase(): string {
    const subtleCrypto = globalThis.crypto;
    if (!subtleCrypto?.getRandomValues) {
      throw new Error('CSPRNG no disponible para generar la clave de cifrado');
    }
    const bytes = new Uint8Array(32);
    subtleCrypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  private async aplicarMigraciones(db: SQLiteDBConnection): Promise<void> {
    const res = await db.query('PRAGMA user_version');
    const versionActual = Number((res.values?.[0] as Record<string, unknown> | undefined)?.['user_version'] ?? 0);

    if (versionActual < 1) {
      await this.migracionV1TablasBase(db);
      await db.execute('PRAGMA user_version = 1');
    }

    if (versionActual < 2) {
      await this.migracionV2UsuariosOfflineSeguros(db);
      await db.execute(`PRAGMA user_version = ${SQLITE_SCHEMA_VERSION}`);
    }
  }

  private async migracionV1TablasBase(db: SQLiteDBConnection): Promise<void> {
    await db.execute(`
      CREATE TABLE IF NOT EXISTS productos (
        idPro TEXT PRIMARY KEY,
        nombrePro TEXT,
        precioVentaPro REAL,
        costoPro REAL,
        existenciaPro INTEGER,
        stockMinimoPro INTEGER,
        tamanoPro TEXT,
        presentacionPro TEXT,
        tipoPro TEXT,
        codigoQR TEXT UNIQUE,
        skuPro TEXT,
        imagenPro TEXT,
        idMarca TEXT,
        idCat TEXT,
        pendienteSync INTEGER DEFAULT 0
      );
    `);
    await this.migrarProductos(db);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS ventas (
        idVenta TEXT PRIMARY KEY,
        fechaVenta TEXT,
        horaVenta TEXT,
        total REAL,
        idEmp TEXT,
        idSuc TEXT,
        pendienteSync INTEGER DEFAULT 0
      );
    `);
    await db.execute(`
      CREATE TABLE IF NOT EXISTS marcas (
        idMarca TEXT PRIMARY KEY,
        nombreMarca TEXT NOT NULL,
        descripMarca TEXT,
        pendienteSync INTEGER DEFAULT 0
      );
    `);
    await db.execute(`
      CREATE TABLE IF NOT EXISTS categorias (
        idCat TEXT PRIMARY KEY,
        nombreCat TEXT NOT NULL,
        descripCat TEXT,
        pendienteSync INTEGER DEFAULT 0
      );
    `);
    await db.execute(
      `CREATE TABLE IF NOT EXISTS sesiones_caja_local(uuidSesionCaja TEXT PRIMARY KEY,idSesionCaja TEXT,idEmp TEXT NOT NULL,idSuc TEXT NOT NULL,fechaHoraApertura TEXT NOT NULL,fondoInicial REAL NOT NULL,fechaHoraCierre TEXT,efectivoContado REAL,observaciones TEXT,estado TEXT NOT NULL,estadoSync TEXT NOT NULL DEFAULT 'PENDIENTE',errorSync TEXT)`,
    );
    await db.execute(
      `CREATE TABLE IF NOT EXISTS ventas_local(uuidVenta TEXT PRIMARY KEY,idVenta TEXT,idSesionCaja TEXT,uuidSesionCaja TEXT NOT NULL,idEmp TEXT NOT NULL,idSuc TEXT NOT NULL,fechaHora TEXT NOT NULL,totalLocal REAL NOT NULL,metodoPago TEXT NOT NULL,montoRecibido REAL,estadoSync TEXT NOT NULL DEFAULT 'PENDIENTE',errorSync TEXT)`,
    );
    await db.execute(
      `CREATE TABLE IF NOT EXISTS detalles_venta_local(id INTEGER PRIMARY KEY AUTOINCREMENT,uuidVenta TEXT NOT NULL,idPro TEXT NOT NULL,nombre TEXT NOT NULL,cantidad INTEGER NOT NULL,precioLocal REAL NOT NULL,subtotalLocal REAL NOT NULL)`,
    );
    await db.execute(
      `CREATE TABLE IF NOT EXISTS movimientos_caja_local(uuidMovimientoCaja TEXT PRIMARY KEY,idMovimientoCaja TEXT,uuidSesionCaja TEXT NOT NULL,idEmp TEXT NOT NULL,tipoMovimiento TEXT NOT NULL,monto REAL NOT NULL,concepto TEXT NOT NULL,fechaHora TEXT NOT NULL,estadoSync TEXT NOT NULL DEFAULT 'PENDIENTE',errorSync TEXT)`,
    );
    await db.execute(
      `CREATE TABLE IF NOT EXISTS cola_sync(id INTEGER PRIMARY KEY AUTOINCREMENT,tipo TEXT NOT NULL,uuid TEXT NOT NULL UNIQUE,payload TEXT NOT NULL,orden INTEGER NOT NULL,estado TEXT NOT NULL DEFAULT 'PENDIENTE',error TEXT,creadoEn TEXT NOT NULL)`,
    );
  }

  /**
   * v2: invalida credenciales offline legacy (SHA-256 sin salt / admin sembrado)
   * y crea la tabla de credenciales con KDF PBKDF2-SHA256 + salt aleatorio.
   * Ventas, caja, catálogo y cola_sync NO se tocan.
   */
  private async migracionV2UsuariosOfflineSeguros(db: SQLiteDBConnection): Promise<void> {
    await db.execute('DROP TABLE IF EXISTS usuarios_offline');
    await db.execute(`
      CREATE TABLE usuarios_offline (
        correo TEXT PRIMARY KEY,
        idEmp TEXT NOT NULL,
        nombre TEXT NOT NULL,
        apellidoPat TEXT,
        apellidoMat TEXT,
        cargo TEXT NOT NULL CHECK (cargo IN ('ADMINISTRADOR', 'CAJERO')),
        idSuc TEXT NOT NULL,
        nombreSuc TEXT NOT NULL,
        activo INTEGER NOT NULL DEFAULT 1,
        kdfAlgoritmo TEXT NOT NULL,
        kdfVersion INTEGER NOT NULL,
        kdfIteraciones INTEGER NOT NULL,
        kdfSaltHex TEXT NOT NULL,
        kdfHashHex TEXT NOT NULL,
        actualizadoEn TEXT NOT NULL
      );
    `);
  }

  private async migrarProductos(db: SQLiteDBConnection): Promise<void> {
    const info = await db.query('PRAGMA table_info(productos)');
    const columnas = new Set(
      (info.values || [])
        .map((columna: { name?: string }) => columna.name)
        .filter((nombre): nombre is string => Boolean(nombre)),
    );
    const migraciones: Array<{ nombre: string; sql: string }> = [
      { nombre: 'costoPro', sql: 'ALTER TABLE productos ADD COLUMN costoPro REAL' },
      { nombre: 'stockMinimoPro', sql: 'ALTER TABLE productos ADD COLUMN stockMinimoPro INTEGER' },
      { nombre: 'skuPro', sql: 'ALTER TABLE productos ADD COLUMN skuPro TEXT' },
      { nombre: 'imagenPro', sql: 'ALTER TABLE productos ADD COLUMN imagenPro TEXT' },
    ];
    for (const migracion of migraciones) {
      if (!columnas.has(migracion.nombre)) {
        await db.execute(migracion.sql);
      }
    }
  }
}
