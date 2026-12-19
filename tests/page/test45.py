"""Update 45 on the note page: a paragraph made a task keeps its words, with a small Task mark at its
end (Done once done; a tap asks the app); the words to make a task from; marking and unmarking; a
task card (tick, open); the chip row leaving out tasks shown in place; goTo a task; "Add to Tasks".
Run: npx tsx tests/page/make.ts && python3 tests/page/test45.py"""
import sys

sys.dont_write_bytecode = True  # no __pycache__ in the repo
sys.path.insert(0, __import__('os').path.dirname(__file__))
from lib import *

ED = "document.querySelector('.ProseMirror').editor"
T1 = {'id': 't1', 'text': 'Call broker about rates', 'done': False, 'when': 'Today', 'state': 'ok'}

with sync_playwright() as p:
    pg = Page(p, 'taskpara')
    need = pg.msgs('cel-card-need')
    check(len(need) == 1 and need[0]['payload']['tasks'] == ['t1'], 'the mark asks about its task')
    check(pg.js("() => !!document.querySelector('p[data-task=\"t1\"] .tk')"), 'mark at the end of its paragraph')
    check(pg.js("() => document.querySelector('p[data-task=\"t1\"]').textContent.startsWith('Call broker about rates')"), 'the words stay as they are')
    pg.send({'cmd': 'cardData', 'notes': [], 'items': [], 'tasks': [T1]})
    check(pg.js("() => document.querySelector('.tk').textContent") == 'Task', 'not done: Task')
    pg.send({'cmd': 'cardData', 'notes': [], 'items': [], 'tasks': [dict(T1, done=True)]})
    check(pg.js("() => { const t = document.querySelector('.tk'); return t.classList.contains('tk-done') && t.textContent === 'Done'; }"), 'done: Done')
    html = pg.js(f"() => {ED}.getHTML()")
    check('<p data-task="t1">Call broker about rates</p>' in html, 'saved: the paragraph keeps its task, no mark text')
    pg.clear()
    pg.tap_el('.tk')
    m = pg.msgs('cel-task-mark')
    check(len(m) == 1 and m[0]['payload']['id'] == 't1', 'tap the mark: the app is asked')
    check(not pg.js(f"() => {ED}.isFocused"), 'no keyboard from the mark')

    # Typing at its end goes into the paragraph; Enter makes a plain new line
    end = pg.js(f"""() => {{ let e = -1; {ED}.state.doc.descendants((n, p) => {{ if (n.attrs && n.attrs.task === 't1') e = p + n.nodeSize - 1; }}); return e; }}""")
    pg.js(f"(p) => {{ {ED}.commands.focus(); {ED}.commands.setTextSelection(p); {ED}.commands.insertContent(' today'); }}", end)
    check('<p data-task="t1">Call broker about rates today</p>' in pg.js(f"() => {ED}.getHTML()"), 'typing at its end: into the paragraph')
    pg.js(f"() => {ED}.commands.splitBlock()")
    pg.js(f"() => {ED}.commands.insertContent('Next')")
    check('<p data-task="t1">Call broker about rates today</p><p>Next</p>' in pg.js(f"() => {ED}.getHTML()"), 'Enter: the new line is not a task')

    # The words to make a task from: the caret's paragraph; then its mark; then off again
    p1 = pg.js(f"""() => {{ let at = -1; {ED}.state.doc.forEach((n, o) => {{ if (at < 0 && n.textContent.startsWith('Order')) at = o; }}); return at; }}""")
    pg.js(f"(p) => {ED}.commands.setTextSelection(p)", p1 + 4)
    pg.clear()
    pg.send({'cmd': 'taskFrom'})
    f = pg.msgs('cel-task-from')
    check(len(f) == 1 and f[0]['payload'] == {'text': 'Order 200 bags from Ramesh', 'pos': p1, 'direct': False}, f'taskFrom: the paragraph and its place {f}')
    pg.js(f"(p) => {ED}.commands.setTextSelection({{ from: p + 1, to: p + 10 }})", p1)
    pg.clear()
    pg.send({'cmd': 'taskFrom'})
    f = pg.msgs('cel-task-from')
    check(len(f) == 1 and f[0]['payload']['text'] == 'Order 200', 'taskFrom with words selected: those words')
    pg.js(f"() => {ED}.commands.setTextSelection(1)")
    pg.clear()
    pg.send({'cmd': 'taskFrom'})
    f = pg.msgs('cel-task-from')
    check(len(f) == 1 and f[0]['payload']['pos'] == -1 and f[0]['payload']['text'] == '', 'taskFrom in the title: nothing')
    pg.send({'cmd': 'markTask', 'id': 't2', 'pos': p1})
    check('<p data-task="t2">Order 200 bags from Ramesh</p>' in pg.js(f"() => {ED}.getHTML()"), 'markTask: the paragraph is a task')
    pg.send({'cmd': 'unmarkTask', 'id': 't2'})
    check('<p>Order 200 bags from Ramesh</p>' in pg.js(f"() => {ED}.getHTML()"), 'unmarkTask: plain again')

    # Beside the folder: tasks shown in place are left out
    pg.send({'cmd': 'links', 'items': [{'id': 't1', 'kind': 'task', 'label': 'Call broker'}, {'id': 't9', 'kind': 'task', 'label': 'Whole note'}]})
    chips = pg.js("() => [...document.querySelectorAll('.item-chip')].map((c) => c.textContent)")
    check(chips == ['Whole note'], f'chip row: only the task not shown in place {chips}')

    # goTo a task: finds its paragraph
    pg.clear()
    pg.send({'cmd': 'goTo', 'task': 't1'})
    pg.pg.wait_for_timeout(300)
    check(not pg.msgs('cel-goto-missing'), 'goTo task: found')
    pg.send({'cmd': 'goTo', 'task': 'zz'})
    pg.pg.wait_for_timeout(300)
    gm = pg.msgs('cel-goto-missing')
    check(len(gm) == 1 and gm[0]['payload'] == 'task', 'goTo a task not here: says so')

    # Words selected: the words menu has Add to Tasks
    pg.js(f"(p) => {{ {ED}.commands.focus(); {ED}.commands.setTextSelection({{ from: p + 1, to: p + 6 }}); }}", p1)
    pg.send({'cmd': 'kb', 'up': True})
    pg.pg.wait_for_timeout(700)
    has = pg.js("() => { const b = document.querySelector('.sel-menu.shown [aria-label=\"Add to Tasks\"]'); return !!b; }")
    check(has, 'words menu: Add to Tasks')
    if has:
        pg.clear()
        pg.js("() => document.querySelector('.sel-menu.shown [aria-label=\"Add to Tasks\"]').click()")
        pg.pg.wait_for_timeout(150)
        f = pg.msgs('cel-task-from')
        check(len(f) == 1 and f[0]['payload'] == {'text': 'Order', 'pos': p1, 'direct': True}, f'Add to Tasks: the words, straight to the task box {f}')
    check(pg.errs == [], 'no page errors: ' + '; '.join(pg.errs[:3]))
    pg.close()

    # A task card: box, words, day; tick it; open it
    pg = Page(p, 'taskcard')
    need = pg.msgs('cel-card-need')
    check(len(need) == 1 and need[0]['payload']['tasks'] == ['t5'], 'task card asks about its task')
    check(pg.js("() => document.querySelector('.lc-taskcard .lc-tw').textContent") == 'Bags', 'saved words until the app answers')
    pg.send({'cmd': 'cardData', 'notes': [], 'items': [], 'tasks': [{'id': 't5', 'text': 'Buy 200 bags', 'done': False, 'when': 'Tomorrow · 7:00 AM', 'state': 'ok'}]})
    check(pg.js("() => document.querySelector('.lc-taskcard .lc-tw').textContent") == 'Buy 200 bags', 'task card: its words now')
    check(pg.js("() => document.querySelector('.lc-taskcard small').textContent") == 'Tomorrow · 7:00 AM', 'task card: its day and time')
    pg.clear()
    pg.tap_el('.lc-tcheck')
    t = pg.msgs('cel-task-tick')
    check(len(t) == 1 and t[0]['payload'] == {'id': 't5', 'done': True}, 'tick the box: done')
    check(pg.js("() => document.querySelector('.lc-taskcard').classList.contains('lc-tdone')"), 'ticked at once')
    pg.clear()
    pg.tap_el('.lc-taskcard .lc-tw')
    o = pg.msgs('cel-card-open')
    check(len(o) == 1 and o[0]['payload'] == {'kind': 'task', 'ref': 't5'}, 'tap the words: open the task')
    check('data-link-card="task" data-task-link="t5"' in pg.js(f"() => {ED}.getHTML()"), 'saved: task card')
    pg.send({'cmd': 'cardData', 'notes': [], 'items': [], 'tasks': [{'id': 't5', 'text': '', 'done': False, 'when': '', 'state': 'gone'}]})
    check(pg.js("() => document.querySelector('.lc-taskcard small').textContent") == 'Deleted task', 'deleted task: says so')
    check(pg.errs == [], 'no page errors: ' + '; '.join(pg.errs[:3]))
    pg.close()

report('test45')
