import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { minutesOf, ymd } from './dates';
import { fmtDate, fmtDay, fmtTime } from './format';
import { addProblem, formatReport, parseProblems, type Problem } from './problemLog';
import { appStorage } from './storage';

/**
 * The problem log: errors and crashes are kept on the phone (newest first) so they can be
 * shared from Settings. Logging never throws, so it can't make a problem worse.
 */

const KEY = 'celestial-problems';

let list: Problem[] | null = null;
const listeners = new Set<() => void>();

function current(): Problem[] {
  if (list === null) {
    try {
      list = parseProblems(appStorage.getItem(KEY) as string | null);
    } catch {
      list = [];
    }
  }
  return list;
}

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // a broken listener must not stop the others
    }
  }
}

export function logProblem(where: string, err: unknown, fatal = false): void {
  try {
    list = addProblem(current(), where, err, fatal, Date.now());
    appStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage unavailable: keep it in memory only
  }
  if (__DEV__) console.warn(`[Celestial] ${where}`, err);
  notify();
}

export function getProblems(): Problem[] {
  return current();
}

export function clearProblems(): void {
  list = [];
  try {
    appStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
  notify();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useProblems(): Problem[] {
  return useSyncExternalStore(subscribe, current, current);
}

type ErrorUtilsLike = {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (fn: (error: unknown, isFatal?: boolean) => void) => void;
};

type HermesLike = {
  enablePromiseRejectionTracker?: (options: {
    allRejections: boolean;
    onUnhandled: (id: number, rejection: unknown) => void;
    onHandled: (id: number) => void;
  }) => void;
};

let installed = false;

/** Records every uncaught error and unhandled promise. Call once, as early as possible. */
export function installProblemHandlers(): void {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as { ErrorUtils?: ErrorUtilsLike; HermesInternal?: HermesLike };
  try {
    const previous = g.ErrorUtils?.getGlobalHandler?.();
    g.ErrorUtils?.setGlobalHandler?.((error, isFatal) => {
      logProblem(isFatal ? 'The app closed because of an error' : 'Error', error, !!isFatal);
      previous?.(error, isFatal);
    });
  } catch {
    // no global handler on this platform
  }
  // In development React Native already tracks these (and shows them on screen).
  if (!__DEV__) {
    try {
      g.HermesInternal?.enablePromiseRejectionTracker?.({
        allRejections: true,
        onUnhandled: (_id, rejection) => logProblem('Something failed in the background', rejection),
        onHandled: () => {},
      });
    } catch {
      // tracker not available
    }
  }
}

/** "Today 6:55 PM", "Yesterday 9:10 AM", "Tue 1 Dec 7:00 AM" */
export function fmtStamp(ms: number): string {
  const d = new Date(ms);
  return `${fmtDay(ymd(d))} ${fmtTime(minutesOf(d))}`;
}

function fmtAbsolute(ms: number): string {
  const d = new Date(ms);
  return `${fmtDate(ymd(d))} ${fmtTime(minutesOf(d))}`;
}

export type VersionInfo = {
  version: string;
  /** Short native fingerprint: which app file (APK) is installed */
  build: string;
  /** "Update 7", "Build 3" or "local" */
  label: string;
  /** When the running code was published, if known */
  published: Date | null;
  /** True when running the code that came inside the APK */
  builtIn: boolean;
};

export function versionInfo(): VersionInfo {
  const runtime = Updates.runtimeVersion;
  return {
    version: Constants.expoConfig?.version ?? '1.0.0',
    build: runtime ? runtime.slice(0, 7) : 'dev',
    label: process.env.EXPO_PUBLIC_BUILD_LABEL || 'local',
    published: Updates.createdAt ?? null,
    builtIn: Updates.isEmbeddedLaunch,
  };
}

export function versionLine(v: VersionInfo = versionInfo()): string {
  return `Celestial ${v.version} · build ${v.build} · ${v.label}`;
}

export function phoneLine(): string {
  if (Platform.OS !== 'android') return `${Platform.OS} ${String(Platform.Version)}`;
  const c = (Platform.constants ?? {}) as { Brand?: string; Manufacturer?: string; Model?: string; Release?: string };
  const maker = c.Manufacturer || c.Brand || '';
  return `${maker} ${c.Model ?? ''}`.trim() + ` · Android ${c.Release ?? '?'} (API ${String(Platform.Version)})`;
}

export function problemReport(problems: Problem[] = current()): string {
  return formatReport(problems, { app: versionLine(), phone: phoneLine(), now: Date.now() }, fmtAbsolute);
}
