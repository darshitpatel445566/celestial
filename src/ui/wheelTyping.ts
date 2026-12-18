/**
 * Typing into wheels (no phone parts, so it can be tested on its own). A tap on a wheel group's
 * band opens the number keyboard; the digits fill the group's numbers in order, like the iPhone:
 * "730" on the time wheel is 7 (it can't be 7x) and 30; "1030" is 10 and 30; "155" is 1 and 55.
 */

/** One number in a wheel group that can be typed. */
export type TypeSlot = {
  /** Its value now (kept until digits are typed for it) */
  value: number;
  min: number;
  max: number;
  /** Only these values (the nearest one is taken), e.g. snooze lengths */
  allowed?: readonly number[];
};

const digitsOf = (slot: TypeSlot) => String(slot.max).length;

/** Whether one more digit could still be added to `part` (a longer number would be too big). */
export function canExtend(part: string, slot: TypeSlot): boolean {
  return part.length < digitsOf(slot) && Number(`${part}0`) <= slot.max;
}

/** The typed digits shared out among the slots, in order: each takes digits while they still make a number in range. */
export function splitDigits(typed: string, slots: readonly TypeSlot[]): string[] {
  const parts = slots.map(() => '');
  let i = 0;
  for (const ch of typed.replace(/\D/g, '')) {
    while (i < slots.length) {
      if (!parts[i]) {
        parts[i] = ch;
        break;
      }
      if (canExtend(parts[i], slots[i]) && Number(parts[i] + ch) <= slots[i].max) {
        parts[i] += ch;
        break;
      }
      i++;
    }
    if (i >= slots.length) break;
  }
  return parts;
}

/** The slot the next digit goes to (its wheel shows a line under its number); -1 when all are full. */
export function activeSlot(parts: readonly string[], slots: readonly TypeSlot[]): number {
  for (let i = 0; i < slots.length; i++) if (!parts[i] || canExtend(parts[i], slots[i])) return i;
  return -1;
}

/** The nearest allowed value (the smaller one on a tie). */
export function nearest(n: number, allowed: readonly number[]): number {
  let best = allowed[0] ?? n;
  for (const a of allowed) if (Math.abs(a - n) < Math.abs(best - n)) best = a;
  return best;
}

/**
 * The value a part stands for: nothing typed (or a start too small to stand yet, like the 0 of
 * "07"): the value at the start; else the number, kept in range and to an allowed value.
 */
export function typedValue(part: string, slot: TypeSlot, base: number): number {
  if (!part) return base;
  const n = Number(part);
  if (n < slot.min && canExtend(part, slot)) return base;
  const inRange = Math.min(slot.max, Math.max(slot.min, n));
  return slot.allowed ? nearest(inRange, slot.allowed) : inRange;
}

/** All the group's values for these digits, from the values when typing started. */
export function typedValues(typed: string, slots: readonly TypeSlot[], base: readonly number[]): number[] {
  const parts = splitDigits(typed, slots);
  return slots.map((slot, i) => typedValue(parts[i], slot, base[i] ?? slot.value));
}

/** How many digits the group can take at most. */
export const maxDigits = (slots: readonly TypeSlot[]) => slots.reduce((sum, s) => sum + digitsOf(s), 0);
