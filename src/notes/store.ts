/** Opening the notes database once, and lists that reload themselves after every change. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { logProblem } from '../lib/problems';
import { openNotesDb } from './db';
import { ensureTemplates, migrate, purgeExpired, type SqlDb } from './sql';

let opening: Promise<SqlDb> | null = null;

/** The notes database, made ready (schema, Inbox, Templates) on first use; notes deleted 30 days ago go then. */
export function notesDb(): Promise<SqlDb> {
  if (!opening) {
    opening = (async () => {
      const db = await openNotesDb();
      await migrate(db);
      try {
        await ensureTemplates(db);
      } catch (e) {
        logProblem('Making the Templates folder', e);
      }
      try {
        await purgeExpired(db);
      } catch (e) {
        logProblem('Clearing old notes from Recently deleted', e);
      }
      return db;
    })();
    opening.catch((e) => {
      logProblem('Opening the notes database', e);
      opening = null;
    });
  }
  return opening;
}

const listeners = new Set<() => void>();

/** Every open list loads again. */
export function notesChanged(): void {
  listeners.forEach((l) => l());
}

/** Told after every change to notes or folders (the server copy follows them). */
export function onNotesChanged(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Runs a change to notes or folders, then refreshes every list showing them. */
export async function changeNotes<T>(fn: (db: SqlDb) => Promise<T>): Promise<T> {
  const db = await notesDb();
  try {
    return await fn(db);
  } finally {
    notesChanged();
  }
}

/**
 * Loads something from the notes database, and again after every change. `key` says when the
 * question itself changed (e.g. another folder). The newest answer always wins.
 */
export function useNotesQuery<T>(key: string, load: (db: SqlDb) => Promise<T>): { data: T | undefined; failed: boolean } {
  const [state, setState] = useState<{ key: string; data: T | undefined; failed: boolean }>({
    key,
    data: undefined,
    failed: false,
  });
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  useEffect(() => {
    let alive = true;
    let seq = 0;
    const run = () => {
      const mine = ++seq;
      notesDb()
        .then((db) => loadRef.current(db))
        .then((data) => {
          if (alive && mine === seq) setState({ key, data, failed: false });
        })
        .catch((e) => {
          logProblem('Loading notes', e);
          if (alive && mine === seq) setState((s) => ({ ...s, key, failed: true }));
        });
    };
    run();
    listeners.add(run);
    return () => {
      alive = false;
      listeners.delete(run);
    };
  }, [key]);
  // An answer to an older question is not shown for the new one.
  return { data: state.key === key ? state.data : undefined, failed: state.key === key && state.failed };
}

/**
 * For list screens: every time the screen comes back into view (back from a note, back to the
 * Notes tab), its lists load again, so a note's new title or text always shows.
 */
export function useRefreshOnFocus(): void {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      // The first time, the lists are loading already.
      if (first.current) {
        first.current = false;
        return;
      }
      notesChanged();
    }, [])
  );
}
