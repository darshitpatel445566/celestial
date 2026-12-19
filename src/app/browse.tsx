import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { findTab, useBrowser } from '../browser/store';
import { TabSwitcher } from '../browser/TabSwitcher';
import { WebTabPage } from '../browser/WebTabPage';
import { color } from '../ui/theme';

type Params = {
  /** The tab to show (openBrowser opens each page in a new one) */
  tab?: string;
  /** `tabs`: open with the list of tabs showing */
  view?: string;
  /** What Back goes to */
  from?: string;
  /** The note this page was opened from (Add to note puts quotes there) */
  note?: string;
  /**
   * Where in that note: `lb:<address>` (under its link box), `link:<address>` (under the line with
   * the link) or `lookup` (under the line looked up from)
   */
  anchor?: string;
  /** A highlight to scroll to (from a quote's source line) */
  hl?: string;
};

/**
 * Celestial's browser on top of the screen a page was opened from (a note's link, a quote's source,
 * Look up, a Claude page): the page with its row at the bottom, and ‹ on its first page goes back
 * there. Our menu for selected words (highlight in five colours, Note, Copy, Look up, Add to note,
 * Share) works as in the Browser tab; Add to note puts the words into the note it came from.
 */
export default function Browse() {
  const params = useLocalSearchParams<Params>();
  const [tabId, setTabId] = useState<string | null>(() => params.tab ?? null);
  const [switcher, setSwitcher] = useState(params.view === 'tabs');
  const [target] = useState(() => (params.note ? { noteId: params.note, anchor: params.anchor ?? null } : null));
  // Its tab closed from the menu: going back (no other tab opens meanwhile).
  const [leaving, setLeaving] = useState(false);
  const focused = useIsFocused();
  const groups = useBrowser((st) => st.groups);
  const active = useBrowser((st) => st.active);
  const group = groups.find((g) => g.id === active) ?? groups[0];
  // The tab asked for; once it is closed, the one its group shows now. Only this one is loaded.
  const shown = findTab(groups, tabId) ?? findTab(groups, group?.current);
  const shownId = shown?.tab.id ?? null;
  useEffect(() => {
    if (shownId) useBrowser.getState().showTab(shownId);
  }, [shownId]);
  const from = params.from && params.from !== 'Back' ? params.from : 'where you were';
  return (
    <View style={s.root}>
      {shown && !leaving ? (
        <WebTabPage
          key={shown.tab.id}
          tab={shown.tab}
          inTab={false}
          active={focused}
          backTo={from}
          onLeave={() => router.back()}
          // Quotes from this page go to the note it was opened from (only the tab opened from there).
          target={shown.tab.id === params.tab ? target : null}
          hl={shown.tab.id === params.tab ? (params.hl ?? null) : null}
          count={shown.group.tabs.length}
          onTabs={() => setSwitcher(true)}
          onSwitch={setTabId}
          onClosed={() => {
            setLeaving(true);
            router.back();
          }}
        />
      ) : null}
      <TabSwitcher
        visible={switcher}
        currentId={shownId}
        onPick={(id) => {
          setTabId(id);
          setSwitcher(false);
        }}
        onClose={() => {
          setSwitcher(false);
          if (!shown) router.back();
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({ root: { flex: 1, backgroundColor: color.bg } });
