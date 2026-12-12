import { Stack } from 'expo-router';

import { color } from '../../../ui/theme';

// Notes home first; folders and Recently deleted open on top of it, inside the Notes tab.
export const unstable_settings = { initialRouteName: 'index' };

/** The Notes tab's own pages, so leaving the tab and coming back finds you where you were. */
export default function NotesLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
