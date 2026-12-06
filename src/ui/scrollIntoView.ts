import { createContext, useContext } from 'react';
import type { HostInstance } from 'react-native';

export type ScrollIntoView = {
  /** Scrolls the page so this view is fully visible (above the keyboard, below the header). */
  show: (node?: HostInstance | null) => void;
  /** Same for the text field that has the cursor, once its layout has settled. */
  showFocused: () => void;
};

/** Provided by a scrolling page (the editor), used by rows that open and fields that get the cursor. */
export const ScrollIntoViewContext = createContext<ScrollIntoView | null>(null);

export function useScrollIntoView(): ScrollIntoView | null {
  return useContext(ScrollIntoViewContext);
}
