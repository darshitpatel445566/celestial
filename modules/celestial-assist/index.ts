import { NativeModule, requireOptionalNativeModule } from 'expo';

/** What holding the power button caught in the app you were in. */
export type Capture = {
  /** The page's or video's link, when the app gave one (Chrome, YouTube and others do) */
  url: string | null;
  /** That app: its package and, when the phone tells, its name */
  pkg: string | null;
  app: string | null;
  /** file:// picture of the screen (when "Use screenshot" is on in the assistant settings) */
  shot: string | null;
  width: number;
  height: number;
  at: number;
};

type Events = { capture: () => void };

declare class CelestialAssistNative extends NativeModule<Events> {
  /** The last capture, once (null if none in the last two minutes). */
  take(): Capture | null;
  /** Whether Celestial is the phone's digital assistant app. */
  isAssistant(): boolean;
  /** The phone's real speech service (a package), for dictation while Celestial is the assistant. */
  speechService(): string | null;
  /** Back to the app you were in. */
  goBack(): Promise<boolean>;
}

// Optional: missing on the web preview and in app files built before this module existed.
export default requireOptionalNativeModule<CelestialAssistNative>('CelestialAssist');
