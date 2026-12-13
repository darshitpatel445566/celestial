import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePickingNotes } from '../../../notes/noteActions';
import { NotesHome } from '../../../notes/NotesHome';
import { QuickPill } from '../../../notes/QuickNote';
import { INBOX_ID } from '../../../notes/sql';
import { useRefreshOnFocus } from '../../../notes/store';
import { AddButton, newNoteParams } from '../../../ui/AddMenu';
import { BAR_HEIGHT } from '../../../ui/BottomBar';
import { color } from '../../../ui/theme';

/** The Notes tab's first page: folders, Recently deleted, a quick note (Inbox) and +. */
export default function NotesTab() {
  const insets = useSafeAreaInsets();
  const picking = usePickingNotes((p) => p.active);
  useRefreshOnFocus();
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <NotesHome bottomSpace={insets.bottom + BAR_HEIGHT + 96} />
      {picking ? null : (
        <>
          <QuickPill bottom={insets.bottom + BAR_HEIGHT + 20} folderId={INBOX_ID} from="Notes" />
          <AddButton
            bottom={insets.bottom + BAR_HEIGHT + 16}
            onPick={(choice) => {
              if (choice === 'reminder' || choice === 'alarm') router.push({ pathname: '/edit', params: { kind: choice } });
              else router.push({ pathname: '/note', params: { from: 'Notes', ...newNoteParams(choice) } });
            }}
          />
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
});
