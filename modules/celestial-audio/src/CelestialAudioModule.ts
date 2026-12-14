import { NativeModule, requireOptionalNativeModule } from 'expo';

/** A recording turned into what speech recognition reads best. */
export type SpeechWav = { durationMs: number; bytes: number };

declare class CelestialAudioNative extends NativeModule<Record<string, never>> {
  /**
   * Turns any recording the phone can play (a voice note, a WhatsApp voice message, an mp3) into
   * 16 kHz mono 16-bit WAV at `output` (a file path or file:// address).
   */
  toSpeechWav(input: string, output: string): Promise<SpeechWav>;
}

// Optional: missing on the web preview and on app files built before this module existed.
export default requireOptionalNativeModule<CelestialAudioNative>('CelestialAudio');
