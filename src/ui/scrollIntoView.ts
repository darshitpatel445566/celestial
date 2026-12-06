import { createContext, useContext } from 'react';
import type { HostInstance } from 'react-native';

export type ScrollIntoView = {
  /**
   * Scrolls the page so this view is fully visible (above the keyboard, below the header). When it
   * is taller than the space, `at` (0 = top, 1 = bottom) says which part to show, e.g. the cursor's.
   */
  show: (node?: HostInstance | null, at?: number) => void;
  /** Same for the text field that has the cursor, once its layout has settled. */
  showFocused: () => void;
  /**
   * A long writing area tells where its cursor is (0 = top, 1 = bottom) while it has the cursor,
   * so the part being typed stays above the keyboard; null when it loses the cursor.
   */
  setCursor: (where: (() => number) | null) => void;
};

/** Provided by a scrolling page (the editor), used by rows that open and fields that get the cursor. */
export const ScrollIntoViewContext = createContext<ScrollIntoView | null>(null);

export function useScrollIntoView(): ScrollIntoView | null {
  return useContext(ScrollIntoViewContext);
}
