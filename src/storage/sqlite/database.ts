import * as SQLite from 'expo-sqlite';

export interface SqliteDatabaseHandle {
  open(): Promise<SQLite.SQLiteDatabase>;
  close(): Promise<void>;
}

export function createSqliteDatabase(
  filename = 'kona_fe1.db',
): SqliteDatabaseHandle {
  let database: SQLite.SQLiteDatabase | null = null;
  return {
    async open(): Promise<SQLite.SQLiteDatabase> {
      if (database) return database;
      database = await SQLite.openDatabaseAsync(filename);
      await database.execAsync('PRAGMA journal_mode = WAL;');
      await database.execAsync('PRAGMA foreign_keys = ON;');
      await database.execAsync('PRAGMA wal_autocheckpoint = 100;');
      return database;
    },
    async close(): Promise<void> {
      if (!database) return;
      await database.closeAsync();
      database = null;
    },
  };
}
