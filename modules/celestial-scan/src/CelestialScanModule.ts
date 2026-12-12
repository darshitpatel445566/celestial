import { NativeModule, requireOptionalNativeModule } from 'expo';

/** A finished scan: file:// addresses in Celestial's cache, one JPEG per page and one PDF of all. */
export type ScanResult = {
  pages: string[];
  pdf: string | null;
  pageCount: number;
};

declare class CelestialScanNative extends NativeModule<Record<string, never>> {
  /**
   * Opens Google's document scanner. Resolves null when the person backs out; rejects when the
   * phone has no Google Play services or the scanner can't open.
   */
  scan(pageLimit: number, fromGallery: boolean): Promise<ScanResult | null>;
}

// Optional: missing on the web preview and on app files built before this module existed.
export default requireOptionalNativeModule<CelestialScanNative>('CelestialScan');
