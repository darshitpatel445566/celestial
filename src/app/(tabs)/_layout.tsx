import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';

import { useBrowser } from '../../browser/store';
import { HOME_PAGES } from '../../lib/pages';
import { useUi } from '../../lib/store';
import { usePickingNotes } from '../../notes/noteActions';
import type { HomePage } from '../../lib/store';
import { BottomBar } from '../../ui/BottomBar';
import { color } from '../../ui/theme';

// Alarms opens first, and Back on another tab comes to Alarms before leaving the app.
export const unstable_settings = { initialRouteName: 'index' };

const pageOf = (routeName: string): HomePage => (routeName === 'index' ? 'alarms' : (routeName as HomePage));

/**
 * Our bottom bar on the tabs. Each tab keeps its own place (Notes stays in the folder you left);
 * tapping the tab you are already on goes back to its first page.
 */
function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const current = state.routes[state.index];
  // Picking several notes puts Move, Pin and Delete where the tabs are.
  const picking = usePickingNotes((p) => p.active);
  // The Browser tab slides the bar away while a page is being read.
  const away = useUi((u) => u.barHidden) && current.name === 'browser';
  const press = (page: HomePage) => {
    const route = state.routes.find((r) => pageOf(r.name) === page);
    if (!route) return;
    // On the tab you're on, this same event takes its pages back to the first one.
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    // The Browser tab's first page is its start page (the page stays open in its tab).
    if (route.key === current.key && page === 'browser') useBrowser.getState().setBrowserPage(null);
    if (route.key !== current.key && !event.defaultPrevented) navigateToTab(route.key);
  };
  if (picking) return null;
  return <BottomBar tabs={HOME_PAGES} value={pageOf(current.name)} onChange={press} onReselect={press} hidden={away} />;
}

export default function TabsLayout() {
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="tasks" />
      <Tabs.Screen name="notes" />
      <Tabs.Screen name="claude" />
      <Tabs.Screen name="browser" />
    </Tabs>
  );
}
