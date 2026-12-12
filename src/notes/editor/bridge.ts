import { BridgeExtension, CoreBridge, type BridgeState, type EditorBridge } from '@10play/tentap-editor';

import { CEL_BRIDGE, CEL_COMMAND, CEL_MESSAGES, type CelCommand, type CelMessage, type CelState, type NoteInit } from './protocol';

/** What the app can ask the note page to do. */
export type CelInstance = { cel: (command: CelCommand) => void };

/** A note editor on the app side, and its state with the page's own fields. */
export type NoteEditor = EditorBridge & CelInstance;
export type NoteEditorState = BridgeState & Partial<CelState>;

/** The note page's own document: the title line first, then the text. */
export const NOTE_DOC = CoreBridge.extendExtension({ content: 'noteTitle block+' });

type Handler = (message: CelMessage) => void;

/** Each open note's screen listens to its own editor. */
const handlers = new WeakMap<object, Handler>();

export function listenToNote(editor: EditorBridge, handler: Handler): () => void {
  handlers.set(editor, handler);
  return () => {
    if (handlers.get(editor) === handler) handlers.delete(editor);
  };
}

const isCelMessage = (type: string): type is CelMessage['type'] => (CEL_MESSAGES as readonly string[]).includes(type);

/**
 * The app side of the note page's bridge. Its TipTap part lives in the page (editor-web/), so
 * here it is only a name, the note's starting values and the messages each way.
 */
const CelNativeBridge = new BridgeExtension<CelState, CelInstance, { type: string; payload?: unknown }>({
  forceName: CEL_BRIDGE,
  extendEditorInstance: (send) => ({
    cel: (command: CelCommand) => send({ type: CEL_COMMAND, payload: command }),
  }),
  onEditorMessage: (message, editor) => {
    if (!isCelMessage(message.type)) return false;
    handlers.get(editor)?.(message as CelMessage);
    return true;
  },
});

export function celBridge(init: NoteInit) {
  return CelNativeBridge.configureExtension(init);
}
