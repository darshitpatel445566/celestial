/**
 * Whether the note is being typed in. The app tells the page when the phone's keyboard comes up
 * or goes down (`kb`): with the keyboard down, a tap on a link, a quote's source line or a
 * highlight opens it; with the keyboard up (and the caret in the note), the tap places the caret
 * as in any text. Focus alone can't say this: coming back from another screen, Android gives the
 * note its focus back with the keyboard down. Pages the app doesn't tell (the quick card) go by
 * focus, as before.
 */
import type { EditorView } from '@tiptap/pm/view';

let known = false;
let up = false;

export function setKeyboard(isUp: boolean) {
  known = true;
  up = isUp;
}

export function isTyping(view: EditorView): boolean {
  return known ? up && view.hasFocus() : view.hasFocus();
}
