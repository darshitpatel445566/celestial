import * as SQLite from 'expo-sqlite';

import type { SqlDb, SqlParam } from './sql';

/** The notes database file on the phone (separate from the alarms' key-value store). */
export async function openNotesDb(): Promise<SqlDb> {
  const db = await SQLite.openDatabaseAsync('notes.db');
  await db.execAsync('PRAGMA journal_mode = WAL;');
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params: SqlParam[] = []) => {
      await db.runAsync(sql, params);
    },
    all: <T>(sql: string, params: SqlParam[] = []) => db.getAllAsync<T>(sql, params),
    get: <T>(sql: string, params: SqlParam[] = []) => db.getFirstAsync<T>(sql, params),
    tx: async <T>(fn: () => Promise<T>) => {
      let out: T | undefined;
      await db.withTransactionAsync(async () => {
        out = await fn();
      });
      return out as T;
    },
  };
}
