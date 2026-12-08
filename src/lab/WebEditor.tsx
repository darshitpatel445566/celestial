import { CoreBridge, RichText, TenTapStartKit, useBridgeState, useEditorBridge } from '@10play/tentap-editor';
import { StyleSheet, View } from 'react-native';

import { WEB_SAMPLE } from './samples';
import { Toolbar, type Tool } from './Toolbar';

// The web page inside the editor: the app's colours and sizes (the font is the phone's own for now).
const CSS = `
  body { font-family: sans-serif; font-size: 17px; line-height: 1.5; color: #1D1B3A; background: #FFFFFF; margin: 0; padding: 0 20px; }
  h1 { font-size: 26px; line-height: 1.25; margin: 0.6em 0 0.3em; }
  h2 { font-size: 21px; line-height: 1.3; margin: 0.6em 0 0.3em; }
  blockquote { border-left: 3px solid #FFC93D; margin: 0.6em 0; padding-left: 12px; color: #6B6982; }
  ul[data-type="taskList"] li[data-checked="true"] > div { color: #A6A4B5; text-decoration: line-through; }
  input[type="checkbox"] { accent-color: #26245E; width: 18px; height: 18px; }
  ::selection { background: rgba(255, 201, 61, 0.45); }
`;

/** TipTap inside a web view: nested points, undo, everything; the question is how it feels to type in. */
export function WebEditor() {
  const editor = useEditorBridge({
    autofocus: false,
    avoidIosKeyboard: true,
    initialContent: WEB_SAMPLE,
    bridgeExtensions: [...TenTapStartKit, CoreBridge.configureCSS(CSS)],
  });
  const st = useBridgeState(editor);
  const inTasks = st.isTaskListActive;
  const tools: Tool[] = [
    {
      key: 'h',
      icon: 'format-header-2',
      label: 'Heading',
      active: st.headingLevel === 2,
      onPress: () => editor.toggleHeading(2),
    },
    { key: 'b', icon: 'format-bold', label: 'Bold', active: st.isBoldActive, onPress: () => editor.toggleBold() },
    {
      key: 'i',
      icon: 'format-italic',
      label: 'Italic',
      active: st.isItalicActive,
      onPress: () => editor.toggleItalic(),
    },
    {
      key: 'ul',
      icon: 'format-list-bulleted',
      label: 'Bullets',
      active: st.isBulletListActive,
      onPress: () => editor.toggleBulletList(),
    },
    {
      key: 'ol',
      icon: 'format-list-numbered',
      label: 'Numbers',
      active: st.isOrderedListActive,
      onPress: () => editor.toggleOrderedList(),
    },
    {
      key: 'cb',
      icon: 'format-list-checks',
      label: 'Checkboxes',
      active: st.isTaskListActive,
      onPress: () => editor.toggleTaskList(),
    },
    {
      key: 'q',
      icon: 'format-quote-close',
      label: 'Quote',
      active: st.isBlockquoteActive,
      onPress: () => editor.toggleBlockquote(),
    },
    {
      key: 'in',
      icon: 'format-indent-increase',
      label: 'Subpoint',
      disabled: !(inTasks ? st.canSinkTaskListItem : st.canSink),
      onPress: () => (inTasks ? editor.sinkTaskListItem() : editor.sink()),
    },
    {
      key: 'out',
      icon: 'format-indent-decrease',
      label: 'Back to a point',
      disabled: !(inTasks ? st.canLiftTaskListItem : st.canLift),
      onPress: () => (inTasks ? editor.liftTaskListItem() : editor.lift()),
    },
    { key: 'undo', icon: 'undo', label: 'Undo', disabled: !st.canUndo, onPress: () => editor.undo() },
    { key: 'redo', icon: 'redo', label: 'Redo', disabled: !st.canRedo, onPress: () => editor.redo() },
  ];
  return (
    <View style={s.flex}>
      <View style={s.flex}>
        <RichText editor={editor} />
      </View>
      <Toolbar tools={tools} />
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
});
