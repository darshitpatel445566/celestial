"""Update 44 on the note page: cards for a note (its open tasks to tick) and for an alarm or reminder,
what they ask the app for, their taps, ⋯, saving, Show as link, and a chip shown as a card.
Run: npx tsx tests/page/make.ts && python3 tests/page/test44.py"""
import sys

sys.dont_write_bytecode = True  # no __pycache__ in the repo
sys.path.insert(0, __import__('os').path.dirname(__file__))
from lib import *

ED = "document.querySelector('.ProseMirror').editor"
NOTE = {'id': 'n2', 'title': 'Rates', 'bg': '#fdf2d6', 'border': '#f8e3a6', 'tasks': [{'index': 0, 'text': 'Diesel'}, {'index': 2, 'text': 'Bags'}], 'open': 4, 'total': 5, 'preview': '', 'state': 'ok'}
ITEM = {'id': 'a1', 'kind': 'alarm', 'time': '7:00 AM', 'line': 'Gym · Daily', 'state': 'ok'}

with sync_playwright() as p:
    pg = Page(p, 'cards')
    check(pg.js("() => document.querySelectorAll('.lc').length") == 2, 'two cards drawn from saved text')
    need = pg.msgs('cel-card-need')
    check(len(need) == 1 and need[0]['payload'] == {'notes': ['n2'], 'items': ['a1'], 'tasks': []}, 'one ask for both cards')
    check(pg.js("() => document.querySelector('.lc-note b').textContent") == 'Rates', 'saved name until the app answers')
    pg.send({'cmd': 'cardData', 'notes': [NOTE], 'items': [ITEM]})
    check(pg.js("() => document.querySelectorAll('.lc-note .lc-task').length") == 2, 'note card: its open tasks')
    check(pg.js("() => document.querySelector('.lc-note .lc-sub').textContent") == '+ 2 more', 'note card: + 2 more')
    check(pg.js("() => document.querySelector('.lc-note').style.background") != '', 'note card: its colour')
    check(pg.js("() => document.querySelector('.lc-item b').textContent") == '7:00 AM', 'alarm card: its time')
    check(pg.js("() => document.querySelector('.lc-item small').textContent") == 'Gym · Daily', 'alarm card: name and when')
    before = pg.js(f"() => {ED}.getHTML()")
    check('data-link-card="note" data-note-link="n2" data-label="Rates"' in before, 'saved: note card')
    check('data-link-card="alarm" data-item-link="a1" data-label="Gym"' in before, 'saved: alarm card')
    check('lc-task' not in before, 'what a card shows is not saved')

    # Taps: tick, open, ⋯ — none raise the keyboard
    pg.clear()
    pg.tap_el('.lc-note .lc-check', 1)
    t = pg.msgs('cel-card-tick')
    check(len(t) == 1 and t[0]['payload'] == {'note': 'n2', 'index': 2}, 'tick: the task by its index')
    check(pg.js("() => document.querySelectorAll('.lc-note .lc-task')[1].classList.contains('lc-done')"), 'ticked at once')
    check(not pg.js(f"() => {ED}.isFocused"), 'no keyboard from a tick')
    pg.clear()
    pg.tap_el('.lc-note .lc-head b')
    o = pg.msgs('cel-card-open')
    check(len(o) == 1 and o[0]['payload'] == {'kind': 'note', 'ref': 'n2'}, 'tap a note card: open it')
    pg.clear()
    pg.tap_el('.lc-item .lc-text')
    o = pg.msgs('cel-card-open')
    check(len(o) == 1 and o[0]['payload'] == {'kind': 'alarm', 'ref': 'a1'}, 'tap an alarm card: open it')
    pg.clear()
    pg.tap_el('.lc-item .lc-more')
    m = pg.msgs('cel-card-more')
    check(len(m) == 1 and m[0]['payload']['ref'] == 'a1' and m[0]['payload']['pos'] >= 0, 'alarm ⋯: where it is')
    check(not pg.js(f"() => {ED}.isFocused"), 'no keyboard from taps')
    check(pg.js(f"() => {ED}.getHTML()") == before, 'taps change nothing in the note')

    # Gone and off
    pg.send({'cmd': 'cardData', 'notes': [dict(NOTE, state='gone', title='')], 'items': [dict(ITEM, state='gone')]})
    check(pg.js("() => document.querySelector('.lc-note').classList.contains('lc-off')"), 'gone note: grey')
    check(pg.js("() => document.querySelector('.lc-note b').textContent") == 'Rates', 'gone note: saved name')
    check(pg.js("() => document.querySelector('.lc-item small').textContent") == 'Gym · deleted', 'gone alarm: says so')
    pg.send({'cmd': 'cardData', 'notes': [NOTE], 'items': [dict(ITEM, kind='reminder')]})
    check(pg.js("() => document.querySelector('.lc-item').classList.contains('lc-reminder')"), 'made a reminder since: blue')

    # Show as link, remove
    pos = m[0]['payload']['pos']
    pg.send({'cmd': 'cardRemove', 'ref': 'a1', 'pos': pos})
    check(pg.js("() => document.querySelectorAll('.lc-item').length") == 0, 'remove: the card goes')
    pg.send({'cmd': 'cardToLink', 'ref': 'n2', 'pos': -1})
    check(pg.js("() => document.querySelectorAll('.lc').length") == 0, 'show as link: no card')
    check(pg.js("() => { const c = document.querySelector('.nl'); return !!c && c.getAttribute('data-note-link') === 'n2'; }"), 'show as link: a chip to it')

    # goTo a link finds a card too ("Linked from" opens a note at its link)
    pg.send({'cmd': 'linkCard', 'card': {'kind': 'note', 'ref': 'n9', 'label': 'Belts'}})
    pg.clear()
    pg.send({'cmd': 'goTo', 'link': 'n9'})
    pg.pg.wait_for_timeout(300)
    check(len(pg.msgs('cel-goto-missing')) == 0, 'goTo link: finds a card')
    check(pg.errs == [], 'no page errors: ' + '; '.join(pg.errs[:3]))
    pg.close()

    # Inserting at the caret: an empty line becomes the card (and a line after it)
    pg = Page(p, 'empty')
    pg.tap_el('.ProseMirror p')
    pg.send({'cmd': 'linkCard', 'card': {'kind': 'reminder', 'ref': 'r1', 'label': 'Pay rent'}})
    html = pg.js(f"() => {ED}.getHTML()")
    check(html.count('data-link-card') == 1 and 'data-link-card="reminder" data-item-link="r1"' in html, 'card in place of the empty line')
    check(pg.js(f"() => {ED}.state.selection.$from.parent.type.name") == 'paragraph', 'caret on the line after it')
    pg.close()

    # In a line of words: after the line, the words untouched
    pg = Page(p, 'words')
    pg.tap_el('.ProseMirror p')
    pg.send({'cmd': 'linkCard', 'card': {'kind': 'note', 'ref': 'n5', 'label': 'Mill'}})
    html = pg.js(f"() => {ED}.getHTML()")
    check('<p>Some text</p><div data-link-card="note"' in html, 'card after the line it was asked from')
    pg.close()

    # A chip as a card (typing, caret after the chip: its bar has Card): alone on its line → the
    # line becomes the card; among words → the chip goes, the card follows the line
    pg = Page(p, 'cardchip')
    chip_at = lambda i: pg.js(f"""(i) => {{ let f = []; {ED}.state.doc.descendants((n, p) => {{ if (n.type.name === 'noteLink') f.push(p); }}); return f[i] ?? -1; }}""", i)
    def card_from_chip(i):
        pg.js(f"() => {ED}.commands.focus()")
        pg.js(f"(p) => {ED}.commands.setTextSelection(p)", chip_at(i) + 1)
        pg.pg.wait_for_timeout(500)
        ok = pg.js("() => { const b = document.querySelector('.nl-bar [data-act=card]'); return !!b && !b.hidden && b.closest('.nl-bar').classList.contains('shown'); }")
        if ok:
            pg.pg.click('.nl-bar [data-act="card"]', timeout=3000)
            pg.pg.wait_for_timeout(150)
        return ok
    check(card_from_chip(0), 'chip bar: Card')
    html = pg.js(f"() => {ED}.getHTML()")
    check(html.startswith('<h1 data-note-title="" class="note-title">Plan</h1><div data-link-card="note" data-note-link="n2"'), 'alone: the line became the card')
    check(card_from_chip(0), 'chip bar: Card (second chip)')
    html = pg.js(f"() => {ED}.getHTML()")
    check('<p>Words more</p><div data-link-card="note" data-note-link="n3"' in html, 'among words: chip out, card after the line')
    check(pg.errs == [], 'no page errors: ' + '; '.join(pg.errs[:3]))
    pg.close()

report('test44')
