"""Update 36 on the note page: empty rule, section ids, link chips, Open/Remove bar, insert,
goTo (unfold, scroll, flash), Linked from, read-only."""
import json, sys

sys.dont_write_bytecode = True  # no __pycache__ in the repo
sys.path.insert(0, __import__('os').path.dirname(__file__))
from lib import *

ED = "document.querySelector('.ProseMirror').editor"


def html(pg):
    return pg.js(f"() => {ED}.getHTML()")


def sel(pg):
    return pg.js(f"() => [{ED}.state.selection.from, {ED}.state.selection.to]")


def chip_pos(pg, i=0):
    return pg.js(f"""(i) => {{ let found = []; {ED}.state.doc.descendants((n, p) => {{ if (n.type.name === 'noteLink') found.push(p); }}); return found[i] ?? -1; }}""", i)


def click_bar(pg, act):
    vis = pg.js("(a) => { const b = document.querySelector('.nl-bar [data-act=\"' + a + '\"]'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && getComputedStyle(b.closest('.nl-bar')).visibility !== 'hidden' && b.closest('.nl-bar').classList.contains('shown'); }", act)
    if not check(vis, f'the bar\'s {act} button can be pressed'):
        return False
    pg.pg.click(f'.nl-bar [data-act="{act}"]', timeout=3000)
    return True


def shown(pg, css):
    return pg.js("(c) => { const e = document.querySelector(c); return !!e && e.classList.contains('shown'); }", css)


with sync_playwright() as p:
    # ── 1. Empty means nothing at all ───────────────────────────────────────
    for name, want in [('empty', True), ('photo', False), ('list', False), ('words', False)]:
        pg = Page(p, name)
        st = pg.state()
        check(st and st.get('celEmpty') is want, f'{name}: celEmpty is {want} (got {st and st.get("celEmpty")})')
        if name == 'empty':
            pg.send({'cmd': 'template', 'title': 'Meeting – 15 December 2026', 'html': '<h2>Agenda</h2><p></p>'})
            pg.pg.wait_for_timeout(400)
            check(pg.state().get('celEmpty') is False, 'after a template the note is not empty')
            pg.js(f"() => {ED}.chain().selectAll().deleteSelection().run()")
            pg.pg.wait_for_timeout(400)
            check(pg.state().get('celEmpty') is True, 'cleared again: empty again (chips come back)')
            pg.send({'cmd': 'noteLink', 'link': {'note': 'n9', 'section': None, 'label': 'Rates'}})
            pg.pg.wait_for_timeout(400)
            check(pg.state().get('celEmpty') is False, 'a note link alone is something')
        check(not pg.errs, f'{name}: no page errors {pg.errs[:2]}')
        pg.close()

    # ── 2. Section ids ───────────────────────────────────────────────────────
    pg = Page(p, 'sections')
    h = html(pg)
    sids = pg.js("() => [...document.querySelectorAll('.ProseMirror h2')].map((e) => e.getAttribute('data-sid'))")
    check(len(sids) == 3 and all(sids) and len(set(sids)) == 3, f'every heading has its own id {sids}')
    check(sids[1] == 'sKeep', 'an id it had is kept (first of two copies)')
    check(pg.state().get('celCanUndo') is False, 'giving ids is not an edit to undo')
    c = pg.msgs('cel-content')
    check(bool(c) and 'data-sid="sKeep"' in c[-1]['payload']['html'], 'the ids reach the app to be saved')
    pg.js(f"() => {ED}.commands.insertContentAt({ED}.state.doc.content.size, '<h2 data-sid=\"sKeep\">Pasted copy</h2>')")
    pg.pg.wait_for_timeout(200)
    sids2 = pg.js("() => [...document.querySelectorAll('.ProseMirror h2')].map((e) => e.getAttribute('data-sid'))")
    check(len(sids2) == 4 and len(set(sids2)) == 4 and sids2[1] == 'sKeep', f'a pasted copy gets its own id {sids2}')
    # Split a heading in the middle: both halves keep unique ids.
    pos = pg.js(f"""() => {{ let at = -1; {ED}.state.doc.forEach((n, p) => {{ if (at < 0 && n.textContent === 'Diesel') at = p + 4; }}); return at; }}""")
    pg.js(f"(p) => {{ {ED}.commands.focus(); {ED}.commands.setTextSelection(p); {ED}.commands.splitBlock(); }}", pos)
    pg.pg.wait_for_timeout(200)
    hs = pg.js("() => [...document.querySelectorAll('.ProseMirror h2')].map((e) => e.getAttribute('data-sid'))")
    check(len(set(x for x in hs if x)) == len([x for x in hs if x]), f'after a split, ids stay unique {hs}')
    check(not pg.errs, f'sections: no page errors {pg.errs[:2]}')
    pg.close()

    # ── 3. Chips: names from the app, taps, the bar ──────────────────────────
    pg = Page(p, 'chips')
    check(pg.js("() => document.querySelectorAll('.ProseMirror .nl').length") == 3, 'three chips drawn')
    need = pg.msgs('cel-nl-need')
    check(bool(need) and need[0]['payload'] == ['r1', 'gone1', 'del1'], f'the page asks for its chips’ notes {need and need[0]["payload"]}')
    words = pg.js("() => [...document.querySelectorAll('.nl .nl-t')].map((e) => e.textContent)")
    check(words == ['Rates › Diesel', 'Old note', 'Binned'], f'saved words show first {words}')
    pg.send({'cmd': 'nlData', 'items': [
        {'id': 'r1', 'title': 'Rates 2026', 'sections': {'sD': 'Diesel price'}, 'state': 'ok'},
        {'id': 'gone1', 'title': '', 'sections': {}, 'state': 'gone'},
        {'id': 'del1', 'title': 'Binned note', 'sections': {}, 'state': 'deleted'},
    ]})
    words = pg.js("() => [...document.querySelectorAll('.nl .nl-t')].map((e) => e.textContent)")
    check(words == ['Rates 2026 › Diesel price', 'Old note', 'Binned note'], f'then the names as they are now {words}')
    grey = pg.js("() => [...document.querySelectorAll('.nl')].map((e) => e.classList.contains('nl-gone'))")
    check(grey == [False, True, True], f'deleted and gone notes are grey {grey}')
    check('Ramesh sends Rates › Diesel by Friday' in pg.js(f"() => {ED}.getText()"), 'the chip’s words are part of the note’s text')
    # Reading: a tap opens it, no keyboard.
    pg.send({'cmd': 'kb', 'up': False})
    pg.clear()
    pg.tap_el('.nl', 0)
    pg.pg.wait_for_timeout(150)
    op = pg.msgs('cel-nl-open')
    check(len(op) == 1 and op[0]['payload'] == {'note': 'r1', 'section': 'sD'}, f'reading: tap opens the note at the part {op}')
    check(not pg.js(f"() => {ED}.view.hasFocus()"), 'reading: the tap did not start typing')
    # Typing: the caret goes after the chip, the bar shows; Remove takes the chip and its space.
    pg.tap_el('.ProseMirror p', 2, 0.9, 0.5)
    pg.send({'cmd': 'kb', 'up': True})
    check(pg.js(f"() => {ED}.view.hasFocus()"), 'typing: focused')
    pg.clear()
    pg.tap_el('.nl', 0)
    pg.pg.wait_for_timeout(500)
    cp = chip_pos(pg, 0)
    check(sel(pg) == [cp + 1, cp + 1], f'typing: caret just after the chip {sel(pg)} vs {cp + 1}')
    check(not pg.msgs('cel-nl-open'), 'typing: the tap did not open the note')
    check(shown(pg, '.nl-bar'), 'typing: the Open · Remove bar shows')
    check(not pg.js("() => [...document.querySelectorAll('.sel-menu.shown')].some((e) => !e.classList.contains('link-bar'))"), 'typing: no other menu over it')
    click_bar(pg, 'remove')
    pg.pg.wait_for_timeout(200)
    check(pg.js("() => document.querySelectorAll('.ProseMirror .nl').length") == 2, 'Remove takes the chip')
    check('<p>Ramesh sends by Friday</p>' in html(pg), f'…and its space {html(pg)[:120]}')
    pg.js(f"() => {ED}.commands.undo()")
    pg.pg.wait_for_timeout(200)
    check(pg.js("() => document.querySelectorAll('.ProseMirror .nl').length") == 3, 'undo brings it back')
    pg.send({'cmd': 'flush', 'id': 7})
    pg.pg.wait_for_timeout(200)
    txt = [m['payload']['text'] for m in pg.msgs('cel-content') if m['payload'].get('flushId') == 7]
    check(bool(txt) and 'Ramesh sends Rates › Diesel by Friday' in txt[-1], f'the note’s text (search, lists) has the link’s words in the line {txt[-1:]}')
    # Open in the bar.
    pg.js(f"(p) => {ED}.commands.setTextSelection(p)", chip_pos(pg, 0) + 1)
    pg.pg.wait_for_timeout(500)
    check(shown(pg, '.nl-bar'), 'caret after a chip: bar shows')
    pg.clear()
    click_bar(pg, 'open')
    pg.pg.wait_for_timeout(150)
    op = pg.msgs('cel-nl-open')
    check(len(op) == 1 and op[0]['payload']['note'] == 'r1', 'Open in the bar opens the note')
    # A chip selected on its own (as by the handles): its bar, not the words menu.
    pg.js(f"(p) => {{ {ED}.commands.focus(); {ED}.commands.setNodeSelection(p); }}", chip_pos(pg, 1))
    pg.pg.wait_for_timeout(600)
    check(shown(pg, '.nl-bar'), 'chip selected: its bar shows')
    check(not pg.js("() => [...document.querySelectorAll('.sel-menu.shown')].some((e) => !e.classList.contains('link-bar'))"), 'chip selected: no words menu')
    check(not pg.errs, f'chips: no page errors {pg.errs[:2]}')
    pg.close()

    # ── 4. Making a link ─────────────────────────────────────────────────────
    pg = Page(p, 'words')
    end = pg.js(f"() => {ED}.state.doc.content.size - 1")
    pg.js(f"(p) => {{ {ED}.commands.focus(); {ED}.commands.setTextSelection(p); }}", end)
    pg.send({'cmd': 'kb', 'up': True})
    pg.send({'cmd': 'noteLink', 'link': {'note': 'x1', 'section': 's2', 'label': 'X note › Part'}})
    pg.pg.wait_for_timeout(150)
    h = html(pg)
    check('<p>Some text <span class="nl" data-note-link="x1" data-section="s2">X note › Part</span> </p>' in h, f'at the caret, with a space each side {h}')
    check(sel(pg)[0] == pg.js(f"() => {ED}.state.doc.content.size - 1"), 'the caret goes after it')
    check(pg.msgs('cel-nl-need')[-1]['payload'] == ['x1'], 'the page asks for the new chip’s note')
    pg.close()
    pg = Page(p, 'chips')
    pg.send({'cmd': 'noteLink', 'link': {'note': 'x2', 'section': None, 'label': 'Plan'}})
    pg.pg.wait_for_timeout(150)
    last = pg.js(f"() => {ED}.state.doc.lastChild.toJSON()")
    check(last['type'] == 'paragraph' and last['content'][0]['type'] == 'noteLink' and last['content'][0]['attrs']['note'] == 'x2',
          f'only reading: it goes on a new line at the end {json.dumps(last)[:160]}')
    pg.js(f"() => {{ {ED}.commands.focus(); {ED}.commands.setTextSelection(3); }}")
    pg.send({'cmd': 'noteLink', 'link': {'note': 'x3', 'section': None, 'label': 'Plan 3'}})
    pg.pg.wait_for_timeout(150)
    title = pg.js(f"() => {ED}.state.doc.firstChild.textContent")
    check(title == 'Meeting', f'never in the title {title!r}')
    check(pg.js(f"() => {ED}.state.doc.lastChild.toJSON().content[0].attrs.note") == 'x3', 'caret in the title: at the end instead')
    check(not pg.errs, f'insert: no page errors {pg.errs[:2]}')
    pg.close()

    # ── 5. goTo: unfold, scroll, flash ───────────────────────────────────────
    pg = Page(p, 'folded')
    check('data-collapsed="true"' in html(pg), 'the part starts folded')
    pg.send({'cmd': 'goTo', 'section': 'sFold'})
    pg.pg.wait_for_timeout(700)
    check('data-collapsed="true"' not in html(pg), 'goTo unfolds the part')
    r = pg.rect('h2[data-sid="sFold"]')
    check(r and 0 <= r['y'] <= 80, f'the part is near the top {r and r["y"]}')
    check(pg.js("() => document.querySelector('h2[data-sid=\"sFold\"]').classList.contains('goto-flash')"), 'the part flashes')
    check(pg.state().get('celCanUndo') is False, 'unfolding to show it is not an edit')
    pg.send({'cmd': 'goTo', 'link': 'src1'})
    pg.pg.wait_for_timeout(700)
    r = pg.rect('.nl')
    check(r and 760 * 0.1 <= r['y'] <= 760 * 0.6, f'the link is in view, a third down {r and r["y"]}')
    check(pg.js("() => document.querySelector('.nl').classList.contains('goto-flash')"), 'the link flashes')
    pg.pg.wait_for_timeout(1900)
    check(not pg.js("() => !!document.querySelector('.goto-flash')"), 'the flash ends')
    pg.clear()
    pg.send({'cmd': 'goTo', 'section': 'nope'})
    pg.send({'cmd': 'goTo', 'link': 'nope'})
    miss = [m['payload'] for m in pg.msgs('cel-goto-missing')]
    check(miss == ['section', 'link'], f'nothing there: the app is told {miss}')
    pg.close()
    pg = Page(p, 'nested')
    pg.send({'cmd': 'goTo', 'section': 'sIn'})
    pg.pg.wait_for_timeout(500)
    check('data-collapsed="true"' not in html(pg), 'a part inside a folded one: the outer one unfolds')
    pg.close()

    # ── 6. Linked from ───────────────────────────────────────────────────────
    pg = Page(p, 'words')
    check(pg.js("() => { const b = document.querySelector('.backlinks'); return !!b && b.hidden && b.previousElementSibling === document.querySelector('.ProseMirror'); }"),
          'Linked from: under the text, hidden while there are none')
    pg.send({'cmd': 'backlinks', 'items': [{'id': 'b1', 'title': 'Meeting', 'line': 'Ramesh sends Rates by Friday'}, {'id': 'b2', 'title': 'Daily review', 'line': ''}]})
    check(pg.js("() => !document.querySelector('.backlinks').hidden"), 'shown when there are some')
    rows = pg.js("() => [...document.querySelectorAll('.bl-row')].map((r) => r.textContent)")
    check(rows == ['MeetingRamesh sends Rates by Friday', 'Daily review'], f'rows: name and line {rows}')
    check(pg.js("() => document.querySelector('.bl-label').textContent") == 'Linked from', 'labelled Linked from')
    pg.clear()
    pg.tap_el('.bl-row', 0)
    pg.pg.wait_for_timeout(200)
    check([m['payload'] for m in pg.msgs('cel-backlink-open')] == ['b1'], 'a tap opens that note')
    check(not pg.js(f"() => {ED}.view.hasFocus()"), 'tapping it doesn’t start typing')
    pg.send({'cmd': 'kb', 'up': True})
    check(pg.js("() => document.querySelector('.backlinks').hidden"), 'steps aside while typing')
    pg.send({'cmd': 'kb', 'up': False})
    check(pg.js("() => !document.querySelector('.backlinks').hidden"), 'back when reading')
    pg.send({'cmd': 'backlinks', 'items': []})
    check(pg.js("() => document.querySelector('.backlinks').hidden"), 'none: hidden')
    pg.close()
    pg = Page(p, 'quick')
    check(pg.js("() => !document.querySelector('.backlinks')"), 'the quick card has no Linked from')
    pg.close()

    # ── 7. Read-only (Recently deleted) ──────────────────────────────────────
    pg = Page(p, 'readonly')
    pg.clear()
    pg.tap_el('.nl', 0)
    pg.pg.wait_for_timeout(150)
    check(len(pg.msgs('cel-nl-open')) == 1, 'read-only: a tap opens the linked note')
    pg.send({'cmd': 'noteLink', 'link': {'note': 'x9', 'section': None, 'label': 'No'}})
    check(pg.js("() => document.querySelectorAll('.ProseMirror .nl').length") == 1, 'read-only: no link can be added')
    pg.close()

    # ── 8. Things nearby that must still work ───────────────────────────────
    pg = Page(p, 'weblink')
    # A web link: caret in it while typing → its own bar (Open · Show as box · Copy).
    pos = pg.js(f"""() => {{ let at = -1; {ED}.state.doc.descendants((n, p) => {{ if (at < 0 && n.isText && n.marks.some((m) => m.type.name === 'link')) at = p + 2; }}); return at; }}""")
    pg.js(f"(p) => {{ {ED}.commands.focus(); {ED}.commands.setTextSelection(p); }}", pos)
    pg.send({'cmd': 'kb', 'up': True})
    pg.pg.wait_for_timeout(600)
    bars = pg.js("() => [...document.querySelectorAll('.link-bar.shown')].map((b) => [...b.querySelectorAll('button')].map((x) => x.textContent).join('|'))")
    check(len(bars) == 1 and 'Open' in bars[0] and 'Remove' not in bars[0], f'web link: its own bar, not the note-link one {bars}')
    # Words selected while typing: the words menu.
    pg.js(f"(p) => {{ {ED}.commands.setTextSelection({{ from: 2, to: 6 }}); }}", 0)
    pg.pg.wait_for_timeout(700)
    check(pg.js("() => [...document.querySelectorAll('.sel-menu.shown')].some((e) => !e.classList.contains('link-bar'))"), 'words selected: the words menu shows')
    # A web address pasted alone on an empty line becomes a box (link boxes still paste first).
    last = pg.js(f"() => {ED}.state.doc.content.size - 1")
    pg.js(f"(p) => {{ {ED}.commands.setTextSelection(p); }}", last)
    pg.js("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'https://example.org/page');
      document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    pg.pg.wait_for_timeout(300)
    check('data-link-box' in html(pg) and 'example.org/page' in html(pg), f'pasted address alone: a link box {html(pg)[-160:]}')
    # Select all → delete: no stray empty link box (it was the first kind of block before).
    pg.js(f"() => {ED}.chain().selectAll().deleteSelection().run()")
    pg.pg.wait_for_timeout(300)
    check('data-link-box' not in html(pg), f'select all → delete leaves no empty link box {html(pg)}')
    check(not pg.errs, f'nearby: no page errors {pg.errs[:2]}')
    pg.close()

sys.exit(1 if report('test36') else 0)
