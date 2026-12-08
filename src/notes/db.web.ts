import type { SqlDb, SqlParam } from './sql';

/**
 * Web is only used to preview screens while building; notes live on the phone. A preview page that
 * loads sql.js (as `initSqlJs`) gets a database that lasts until the tab closes.
 */
type SqlJsStatement = {
  bind: (params: SqlParam[]) => void;
  step: () => boolean;
  getAsObject: () => Record<string, unknown>;
  free: () => void;
};
type SqlJsDatabase = {
  exec: (sql: string) => void;
  run: (sql: string, params?: SqlParam[]) => void;
  prepare: (sql: string) => SqlJsStatement;
};
type InitSqlJs = (config: { locateFile: (file: string) => string }) => Promise<{ Database: new () => SqlJsDatabase }>;

export async function openNotesDb(): Promise<SqlDb> {
  const init = (globalThis as { initSqlJs?: InitSqlJs }).initSqlJs;
  if (!init) throw new Error('Notes are kept on the phone; this web page has no notes database.');
  const SQL = await init({ locateFile: (file) => `/${file}` });
  const db = new SQL.Database();
  const rows = <T>(sql: string, params: SqlParam[]): T[] => {
    const st = db.prepare(sql);
    try {
      st.bind(params);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      return out;
    } finally {
      st.free();
    }
  };
  const adapter: SqlDb = {
    exec: async (sql) => db.exec(sql),
    run: async (sql, params: SqlParam[] = []) => db.run(sql, params),
    all: async <T>(sql: string, params: SqlParam[] = []) => rows<T>(sql, params),
    get: async <T>(sql: string, params: SqlParam[] = []) => rows<T>(sql, params)[0] ?? null,
    tx: async (fn) => {
      db.exec('BEGIN');
      try {
        const out = await fn();
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  // Previews can fill it with sample notes.
  (globalThis as { __notesDb?: SqlDb }).__notesDb = adapter;
  return adapter;
}
