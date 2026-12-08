import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { CelestialTextEvents } from './CelestialText.types';

declare class CelestialTextNative extends NativeModule<CelestialTextEvents> {
  /** Wrapped point lines start under the point's words; line positions arrive as onLines. */
  attachPoints(viewTag: number): Promise<boolean>;
  detachPoints(viewTag: number): Promise<boolean>;
}

// Optional: missing on the web preview and on app files built before this module existed.
export default requireOptionalNativeModule<CelestialTextNative>('CelestialText');
