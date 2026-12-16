import { modoAperturaSqlite, SQLITE_DB_NAME, SQLITE_SCHEMA_VERSION } from './sqlite-database.service';

describe('SQLite cifrado (SQLCipher)', () => {
  it('crea cifrada una base nueva y abre cifrada una ya cifrada', () => {
    expect(modoAperturaSqlite(false, false)).toBe('secret');
    expect(modoAperturaSqlite(true, true)).toBe('secret');
  });

  it('migra a cifrado una base existente en claro', () => {
    expect(modoAperturaSqlite(true, false)).toBe('encryption');
  });

  it('mantiene nombre de base y versión de esquema esperados', () => {
    expect(SQLITE_DB_NAME).toBe('tiendaDB');
    expect(SQLITE_SCHEMA_VERSION).toBe(2);
  });
});
