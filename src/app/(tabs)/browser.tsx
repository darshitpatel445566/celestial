import { useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { StartPage } from '../../browser/StartPage';
import { findTab, useBrowser } from '../../browser/store';
import { TabSwitcher } from '../../browser/TabSwitcher';
import { WebTabPage } from '../../browser/WebTabPage';
import { useUi } from '../../lib/store';
import { color } from '../../ui/theme';

/**
 * The Browser tab: its start page, or the tab you are reading (it stays loaded while you visit
 * another tab of the app, so it is just as you left it). Tap Browser again, or ‹ on a tab's first
 * page, for the start page. Pages opened from a note open on top of it instead (/browse).
 */
export default function BrowserTab() {
  const groups = useBrowser((st) => st.groups);
  const active = useBrowser((st) => st.active);
  const pageId = useBrowser((st) => st.browserPage);
  const shown = findTab(groups, pageId);
  const group = groups.find((g) => g.id === active) ?? groups[0];
  const focused = useIsFocused();
  const [switcher, setSwitcher] = useState(false);
  // The tabs at the bottom come back when you leave (they slide away while a page is read).
  useFocusEffect(useCallback(() => () => useUi.getState().setBarHidden(false), []));

  const show = (id: string | null) => useBrowser.getState().setBrowserPage(id);
  const count = (shown?.group ?? group)?.tabs.length ?? 0;
  return (
    <View style={s.root}>
      {shown ? (
        <WebTabPage
          key={shown.tab.id}
          tab={shown.tab}
          inTab
          active={focused}
          backTo="the start page"
          onLeave={() => show(null)}
          target={null}
          hl={null}
          count={count}
          onTabs={() => setSwitcher(true)}
          onSwitch={show}
          onClosed={show}
        />
      ) : (
        <StartPage count={count} onTabs={() => setSwitcher(true)} />
      )}
      <TabSwitcher
        visible={switcher}
        currentId={shown?.tab.id ?? null}
        onPick={(id) => {
          show(id);
          setSwitcher(false);
        }}
        onClose={() => {
          setSwitcher(false);
          // Switched to another group without picking a tab: its last tab (or the start page).
          const st = useBrowser.getState();
          const now = findTab(st.groups, st.browserPage);
          const g = st.groups.find((x) => x.id === st.active);
          if (g && now && now.group.id !== g.id) show(g.current);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({ root: { flex: 1, backgroundColor: color.bg } });
