"""Update 39 on the note page: "Show in Tasks" above checklists (hidden until the app says), its tap,
its two looks, and goTo for the first checklist. Run: npx tsx tests/page/make.ts && python3 tests/page/test39.py"""
import sys

sys.dont_write_bytecode = True  # no __pycache__ in the repo
sys.path.insert(0, __import__('os').path.dirname(__file__))
from lib import *

ED = "document.querySelector('.ProseMirror').editor"

with sync_playwright() as p:
    pg = Page(p, 'tasks')
    check(pg.js("() => document.querySelectorAll('.tl-pill').length") == 0, 'no pill until the app says')
    pg.send({'cmd': 'tasksFlag', 'show': True, 'on': False})
    check(pg.js("() => document.querySelectorAll('.tl-pill').length") == 1, 'one pill above the checklist')
    check(pg.js("() => document.querySelector('.tl-pill').textContent") == 'Show in Tasks', 'off: Show in Tasks')
    before = pg.js(f"() => {ED}.getHTML()")
    check('tl-pill' not in before, 'the pill is not part of the note')
    pg.clear()
    pg.tap_el('.tl-pill')
    pg.pg.wait_for_timeout(200)
    check(len(pg.msgs('cel-tasks-toggle')) == 1, 'a tap asks the app once')
    check(pg.js(f"() => {ED}.getHTML()") == before, 'the tap changes nothing in the note')
    check(not pg.js(f"() => {ED}.isFocused"), 'no keyboard from the tap')
    pg.send({'cmd': 'tasksFlag', 'show': True, 'on': True})
    check(pg.js("() => document.querySelector('.tl-pill').textContent") == '✓ In Tasks', 'on: In Tasks')
    check(pg.js("() => document.querySelector('.tl-pill').classList.contains('tl-pill-on')"), 'on: yellow look')
    pg.clear()
    pg.send({'cmd': 'goTo', 'tasks': True})
    pg.pg.wait_for_timeout(300)
    check(len(pg.msgs('cel-goto-missing')) == 0, 'goTo finds the checklist')
    check(pg.js("() => !!document.querySelector('.goto-flash')"), 'the checklist flashes')
    pg.send({'cmd': 'tasksFlag', 'show': False, 'on': True})
    check(pg.js("() => document.querySelectorAll('.tl-pill').length") == 0, 'hidden again when the app says')
    check(not pg.errs, f'no page errors {pg.errs}')
    pg.close()

    pg = Page(p, 'words')
    pg.send({'cmd': 'tasksFlag', 'show': True, 'on': False})
    check(pg.js("() => document.querySelectorAll('.tl-pill').length") == 0, 'no checklist: no pill')
    pg.clear()
    pg.send({'cmd': 'goTo', 'tasks': True})
    check(pg.msgs('cel-goto-missing') and pg.msgs('cel-goto-missing')[0].get('payload') == 'tasks', 'no checklist: missing tasks')
    pg.close()
    pg = Page(p, 'taskstart')
    pg.js(f"() => {{ {ED}.commands.focus('start'); }}")
    pg.pg.keyboard.type('Mill')
    pg.pg.keyboard.press('Enter')
    pg.pg.keyboard.type('Weighbridge')
    h = pg.js(f"() => {ED}.getHTML()")
    check('Mill</h1>' in h, f'title typed {h}')
    check(h.count('data-type="taskItem"') == 1 and '<p>Weighbridge</p>' in h, f'Enter in the title goes to the first checklist line {h}')
    check('<p></p><ul' not in h, f'no blank line between title and list {h}')
    pg.close()
sys.exit(1 if report('test39') else 0)
