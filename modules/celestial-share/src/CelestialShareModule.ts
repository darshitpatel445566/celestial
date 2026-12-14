import { NativeModule, requireOptionalNativeModule } from 'expo';

/** A file another app sent, copied into Celestial's cache. */
export type SharedFile = {
  /** file:// address of the copy */
  uri: string;
  name: string;
  mime: string;
  size: number;
  /** Photos: their size, upright */
  width?: number | null;
  height?: number | null;
  /** Audio: its length */
  durationMs?: number | null;
};

/** What came in with "Share" or "Open with": files, and/or text (a link, a message). */
export type Shared = { files: SharedFile[]; text: string | null; subject: string | null; skipped: number };

type Events = { shared: (s: Shared) => void };

declare class CelestialShareNative extends NativeModule<Events> {
  /** What Celestial was opened with, once (null when opened normally). */
  take(): Promise<Shared | null>;
}

// Optional: missing on the web preview and on app files built before this module existed.
export default requireOptionalNativeModule<CelestialShareNative>('CelestialShare');
