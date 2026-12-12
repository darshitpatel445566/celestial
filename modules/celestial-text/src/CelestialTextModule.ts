import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { CelestialTextEvents } from './CelestialText.types';

declare class CelestialTextNative extends NativeModule<CelestialTextEvents> {
  /** Wrapped point lines start under the point's words; line positions arrive as onLines. */
  attachPoints(viewTag: number): Promise<boolean>;
  detachPoints(viewTag: number): Promise<boolean>;
  /** Opens the app's share screen with the text ready. False when the app isn't installed. */
  sendText(packageName: string, text: string): Promise<boolean>;
  /** Whether the app is on the phone (only apps listed in the manifest's queries can be seen). */
  appInstalled(packageName: string): boolean;
}

// Optional: missing on the web preview and on app files built before this module existed.
export default requireOptionalNativeModule<CelestialTextNative>('CelestialText');
