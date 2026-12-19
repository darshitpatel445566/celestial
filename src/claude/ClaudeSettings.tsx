import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';

import { Button, Sheet } from '../ui/controls';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { copyToServer, useServerCopy } from '../sync/serverCopy';
import { canConnectClaude, connectorLive, setClaudeKey, syncClaude, useClaude } from './connector';

function when(at: number): string {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return today ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

/** Settings → Claude: the connector key (kept only on this phone), the connection, and the notes' copy on the server. */
export function ClaudeSettings() {
  const { key, error, checkedAt, syncing } = useClaude();
  const copy = useServerCopy();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const input = useRef<TextInputInstance>(null);
  if (!canConnectClaude()) return null;

  const line = !key
    ? 'Add the key to get the pages Claude pushes to Celestial, with a notification when one arrives.'
    : !connectorLive()
      ? 'Key saved. The connector goes live with the next update of the app.'
      : error ||
        (syncing
          ? 'Checking…'
          : checkedAt
            ? 'Connected. New pages arrive in the Claude tab; while Celestial is closed, it checks about every 15 minutes and lets you know.'
            : 'Key saved.');

  const copyLine = !key
    ? 'With the key, every note, folder, alarm and task is also kept on your server, where Claude can read it.'
    : copy.running
      ? copy.waiting
        ? `Copying… ${copy.waiting} ${copy.waiting === 1 ? 'note' : 'notes'} to go`
        : 'Copying…'
      : copy.error ||
        (copy.at
          ? `${copy.notes ?? 0} ${copy.notes === 1 ? 'note' : 'notes'} on your server · copied ${when(copy.at)}. Changes go up as you make them.`
          : 'Not copied yet.');

  const save = () => {
    if (!draft.trim()) return;
    setClaudeKey(draft);
    setEditing(false);
    void syncClaude();
    void copyToServer();
  };

  return (
    <>
      <T v="footMedium" c={color.ink2} style={s.section}>
        Claude
      </T>
      <View style={s.row}>
        <View style={s.flex}>
          <T v="body">Claude connector</T>
          <T v="foot" c={error ? color.red : color.ink2}>
            {line}
          </T>
        </View>
        <Button
          label={key ? 'Change key' : 'Add key'}
          kind="secondary"
          onPress={() => {
            setDraft('');
            setEditing(true);
          }}
        />
      </View>
      {connectorLive() ? (
        <View style={s.row}>
          <View style={s.flex}>
            <T v="body">Notes on your server</T>
            <T v="foot" c={copy.error ? color.red : color.ink2}>
              {copyLine}
            </T>
          </View>
          {key ? <Button label="Copy now" kind="secondary" onPress={() => void copyToServer()} /> : null}
        </View>
      ) : null}
      <Sheet visible={editing} onClose={() => setEditing(false)} title="Connector key" onShow={() => input.current?.focus()}>
        <T v="foot" c={color.ink2} style={s.pad}>
          The long password you saved on GitHub as CELESTIAL_KEY (the same one Claude’s connector sends). It stays on this phone.
        </T>
        <TextInput
          ref={input}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={save}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Paste the key"
          placeholderTextColor={color.ink3}
          style={s.input}
          accessibilityLabel="Connector key"
        />
        <View style={s.buttons}>
          {key ? (
            <Button
              label="Remove key"
              kind="danger"
              onPress={() => {
                setClaudeKey('');
                setEditing(false);
              }}
            />
          ) : null}
          <View style={s.flex} />
          <Button label="Save" kind="primary" onPress={save} />
        </View>
      </Sheet>
    </>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  section: { paddingHorizontal: SIDE, paddingTop: 28, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: SIDE, paddingVertical: 10 },
  pad: { paddingHorizontal: SIDE, paddingBottom: 12 },
  input: {
    marginHorizontal: SIDE,
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: color.fill,
    color: color.ink,
    fontSize: 16,
  },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: SIDE, paddingTop: 16, paddingBottom: 8 },
});
