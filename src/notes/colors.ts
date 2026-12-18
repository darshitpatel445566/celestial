/** Folder colours: the ready-made ones, the colour wheel's maths, and a shade that reads on white. */

/** The six ready-made colours on the picker's one line (the colour wheel comes after them). */
export const SWATCHES = [
  '#E8A800', // gold
  '#E5484D', // red
  '#27A567', // green
  '#3F80FF', // blue
  '#8E6BD8', // purple
  '#26245E', // navy
] as const;

/** Task note cards: seven ready-made colours (shown very light behind the card), then the wheel. */
export const CARD_SWATCHES = ['#E8A800', '#F07A2B', '#E5484D', '#D8559A', '#8E6BD8', '#3F80FF', '#27A567'] as const;

/** A note card's colour: the one picked for it, else one of the ready-made ones, the same each time for that note. */
export function noteCardColor(id: string, picked: string): string {
  if (picked) return picked;
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CARD_SWATCHES[h % CARD_SWATCHES.length];
}

/** A colour mixed with white: `amount` of the colour (0.14: a very light card). */
export function tint(hex: string, amount: number): string {
  const n = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!n) return '#FFFFFF';
  const v = parseInt(n[1], 16);
  const mix = (c: number) => Math.round(255 - (255 - c) * amount).toString(16).padStart(2, '0');
  return `#${mix((v >> 16) & 255)}${mix((v >> 8) & 255)}${mix(v & 255)}`;
}

/** What the ready-made colours are called (read aloud by TalkBack). */
export const SWATCH_NAMES: Record<string, string> = {
  '#E8A800': 'Gold',
  '#E5484D': 'Red',
  '#27A567': 'Green',
  '#3F80FF': 'Blue',
  '#8E6BD8': 'Purple',
  '#26245E': 'Navy',
  '#F07A2B': 'Orange',
  '#D8559A': 'Pink',
};

export type Hsv = { h: number; s: number; v: number };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** "#RRGGBB" (or "#RGB") to its red, green, blue (0–255); null when it isn't a colour. */
export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const full = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(r: number, g: number, b: number): string {
  const part = (x: number) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

/** Hue in degrees (0 red, 120 green, 240 blue), saturation and brightness from 0 to 1. */
export function hsvToHex({ h, s, v }: Hsv): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp01(s);
  const val = clamp01(v);
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  const [r, g, b] =
    hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return toHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function hexToHsv(hex: string): Hsv {
  const rgb = parseHex(hex);
  if (!rgb) return { h: 0, s: 0, v: 1 };
  const [r, g, b] = rgb.map((x) => x / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return { h: (h + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

/** How bright a colour looks (WCAG relative luminance, 0 black to 1 white). */
export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((x) => {
    const c = x / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast with white, from 1 (white itself) to 21 (black). */
export const contrastOnWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

/**
 * The colour for a folder's icon on a white page: the folder's own colour, made just dark enough
 * to be seen when it is very pale (a near-white pick from the wheel would vanish otherwise).
 */
export function readableTint(hex: string, min = 2): string {
  const rgb = parseHex(hex);
  if (!rgb) return '#E8A800';
  if (contrastOnWhite(hex) >= min) return toHex(...rgb);
  for (let k = 0.95; k > 0; k -= 0.05) {
    const out = toHex(rgb[0] * k, rgb[1] * k, rgb[2] * k);
    if (contrastOnWhite(out) >= min) return out;
  }
  return '#000000';
}

/**
 * Where a touch on the colour wheel lands: hue from the angle (red on the right, going round
 * counter-clockwise), saturation from the distance to the middle (white there).
 */
export function wheelPick(x: number, y: number, radius: number): { h: number; s: number } {
  const dx = x - radius;
  const dy = radius - y;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return { h: (angle + 360) % 360, s: clamp01(Math.hypot(dx, dy) / radius) };
}

/** Where a colour sits on the wheel (the inverse of wheelPick). */
export function wheelSpot(h: number, s: number, radius: number): { x: number; y: number } {
  const a = (h * Math.PI) / 180;
  return { x: radius + Math.cos(a) * s * radius, y: radius - Math.sin(a) * s * radius };
}
