import { EditorContent } from '@tiptap/react';
import { boot } from '@tentap/web/runtime';
import { useTenTap } from '@tentap/web/useTenTap';
import { CoreBridge } from '@tentap/bridges/core';

import type { NoteInit } from '../../src/notes/editor/protocol';
import { CEL_BRIDGE } from '../../src/notes/editor/protocol';
import { CelBridge } from './kit';

const BRIDGES = [CoreBridge, CelBridge];

/** What the app passed for this note (TenTap hands it over as the bridge's config). */
function init(): NoteInit {
  const config = boot().requireConfig();
  const entry = config.bridgeConfigs[CEL_BRIDGE];
  const given = (entry?.optionsConfig ?? {}) as Partial<NoteInit>;
  return {
    date: given.date ?? '',
    folder: given.folder ?? 'Inbox',
    font: given.font ?? 'sans',
    mode: given.mode === 'quick' ? 'quick' : 'note',
  };
}

/** One scrolling page: the date, then the editor (title line, folder chip, text). */
export function Page() {
  const editor = useTenTap({
    bridges: BRIDGES,
    tiptapOptions: {
      editorProps: {
        attributes: { autocapitalize: 'sentences', spellcheck: 'true' },
        // Keep the caret clear of the bar under the editor.
        scrollThreshold: { top: 24, bottom: 48, left: 0, right: 0 },
        scrollMargin: { top: 24, bottom: 48, left: 0, right: 0 },
      },
    },
  });
  const { date, mode } = init();
  // The quick card's smaller page (see styles.css).
  document.documentElement.classList.toggle('quick', mode === 'quick');
  return (
    <div className="page tentap-root">
      {date ? <p className="date">{date}</p> : null}
      <EditorContent editor={editor} className="body" />
    </div>
  );
}
