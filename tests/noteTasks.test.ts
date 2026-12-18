// Run: npx tsx tests/noteTasks.test.ts  (a note's checklist items, for the Tasks page)
import assert from 'node:assert/strict';

import { noteTasks, setNoteTask } from '../src/notes/noteTasks';

const html =
  '<p>Plan</p><ul data-type="taskList">' +
  '<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Weighbridge &amp; belts</p></div></li>' +
  '<li data-type="taskItem" data-checked="true"><p>Call <span class="nl" data-note-link="x">Bran rates</span></p>' +
  '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Inner one</p></li></ul></li>' +
  '</ul><ul><li><p>Not a task</p></li></ul>';

const tasks = noteTasks(html);
assert.deepEqual(tasks, [
  { index: 0, text: 'Weighbridge & belts', checked: false },
  { index: 1, text: 'Call Bran rates', checked: true },
  { index: 2, text: 'Inner one', checked: false },
]);
const ticked = setNoteTask(html, 2, true);
assert.deepEqual(noteTasks(ticked).map((t) => t.checked), [false, true, true]);
assert.deepEqual(noteTasks(setNoteTask(ticked, 1, false)).map((t) => t.checked), [false, false, true]);
assert.equal(setNoteTask(html, 9, true), html, 'no such item: unchanged');
assert.deepEqual(noteTasks('<p>no list</p>'), []);
console.log('noteTasks: 5 passed');
