import { TestBed } from '@angular/core/testing';
import { SqliteDatabaseService } from './sqlite-database.service';

describe('SqliteDatabaseService — DDL de migración v1', () => {
  it('genera DDL válido en SQLite y evita AUTOINCREMENT sobre columnas TEXT', async () => {
    TestBed.configureTestingModule({ providers: [SqliteDatabaseService] });
    const service = TestBed.inject(SqliteDatabaseService);
    const sentencias: string[] = [];
    const fakeDb = {
      execute: async (sql: string) => {
        sentencias.push(sql);
        return { changes: { changes: 0 } };
      },
      query: async () => ({ values: [] }),
    };

    const migracion = service as unknown as { migracionV1TablasBase(db: unknown): Promise<void> };
    await migracion.migracionV1TablasBase(fakeDb);

    const ddl = sentencias.join('\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS ventas');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS ventas_local');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS cola_sync');
    expect(ddl).not.toMatch(/\bTEXT\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/i);
  });
});
