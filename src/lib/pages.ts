import type { Tab } from '../ui/BottomBar';
import type { HomePage } from './store';

/** The bottom bar's pages. Claude's page joins once it has something to show. */
export const HOME_PAGES: Tab<HomePage>[] = [
  { key: 'alarms', label: 'Alarms', icon: 'alarm', iconOn: 'alarm' },
  { key: 'tasks', label: 'Tasks', icon: 'checkbox-marked-circle-outline', iconOn: 'checkbox-marked-circle' },
  { key: 'notes', label: 'Notes', icon: 'note-text-outline', iconOn: 'note-text' },
];
