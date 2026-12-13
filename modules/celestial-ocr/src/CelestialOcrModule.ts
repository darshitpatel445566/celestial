import { NativeModule, requireOptionalNativeModule } from 'expo';

/** A box in the picture: left, top, right, bottom (pixels of the picture as read). */
export type Box = [number, number, number, number];

/** The words read from a picture, line by line, each with where it is. */
export type OcrResult = {
  width: number;
  height: number;
  /** How far the picture was turned to read it upright (0, 90, 180, 270) */
  rotation: number;
  text: string;
  lines: { t: string; b: Box; w: { t: string; b: Box }[] }[];
};

declare class CelestialOcrNative extends NativeModule<Record<string, never>> {
  /**
   * Reads a picture (a file:// or content:// address) with the Latin (English) or Devanagari
   * (Hindi) reader. Rejects with code ERR_OCR_UNAVAILABLE while Google Play services is still
   * fetching that reader (try again later).
   */
  read(uri: string, script: 'latin' | 'devanagari'): Promise<OcrResult>;
}

// Optional: missing on the web preview and on app files built before this module existed.
export default requireOptionalNativeModule<CelestialOcrNative>('CelestialOcr');
