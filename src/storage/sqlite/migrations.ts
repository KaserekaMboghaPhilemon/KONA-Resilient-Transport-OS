import type { SQLiteDatabase } from 'expo-sqlite';
import { SQLITE_SCHEMA_STATEMENTS, SQLITE_SCHEMA_VERSION } from './schema';

export async function runSqliteMigrations(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const statement of SQLITE_SCHEMA_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.runAsync(
      'DELETE FROM cache_metadata',
    );
    await db.runAsync(
      'INSERT INTO cache_metadata (schema_version) VALUES (?)',
      SQLITE_SCHEMA_VERSION,
    );
  });
}
