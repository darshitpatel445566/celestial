import { Clipboard, Linking } from 'react-native';

import { tick } from '../../lib/haptics';
import { logProblem } from '../../lib/problems';
import { useUi } from '../../lib/store';
import { openWebSearch } from '../../ui/WebSearch';
import type { CelInstance } from './bridge';
import type { CelMessage } from './protocol';

/**
 * What both editors (a note's page and the quick card) do the same way: links, haptics, copy,
 * paste without formatting, and the search sheet. True when the message was handled here.
 */
export function handleSharedMessage(m: CelMessage, editor: CelInstance): boolean {
  const showToast = useUi.getState().showToast;
  switch (m.type) {
    case 'cel-open':
      if (/^(https?:|mailto:|tel:)/i.test(m.payload)) Linking.openURL(m.payload).catch(() => {});
      return true;
    case 'cel-haptic':
      tick();
      return true;
    case 'cel-copy':
      if (!m.payload.copied) Clipboard.setString(m.payload.text);
      showToast('Copied', undefined, 'content-copy');
      return true;
    case 'cel-paste':
      Clipboard.getString()
        .then((text) => {
          if (text) editor.cel({ cmd: 'insertText', text });
          else showToast('Nothing to paste', undefined, 'clipboard-outline');
        })
        .catch((e) => logProblem('Reading the clipboard', e));
      return true;
    case 'cel-search':
      openWebSearch(m.payload);
      return true;
    default:
      return false;
  }
}
