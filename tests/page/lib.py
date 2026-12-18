"""The note editor page in headless Chrome, driven like the app drives it.

Make the pages first (they hold the built editorHtml.js, so rebuild the page before):
    npx tsx tests/page/make.ts
then run a test from the repo:  python3 tests/page/test36.py
Needs Python Playwright and Chrome at /usr/bin/google-chrome. Not run by CI (CI runs tests/*.test.ts).
"""
import json, time
from playwright.sync_api import sync_playwright

PAGES = 'file:///tmp/celestial-pages'
notes = []


def check(c, m):
    notes.append(('OK   ' if c else 'FAIL ') + m)
    return c


def info(m):
    notes.append('INFO ' + m)


class Page:
    def __init__(self, p, name, w=393, h=760):
        self.b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        self.ctx = self.b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2.75, is_mobile=True, has_touch=True)
        self.pg = self.ctx.new_page()
        self.errs = []
        self.pg.on('pageerror', lambda e: self.errs.append(str(e)))
        self.pg.on('console', lambda m: self.errs.append(m.text) if m.type == 'error' else None)
        self.pg.goto(f'{PAGES}/{name}.html')
        self.pg.wait_for_function("() => !!document.querySelector('.ProseMirror')", timeout=10000)
        self.pg.wait_for_timeout(500)

    def js(self, code, arg=None):
        return self.pg.evaluate(code, arg) if arg is not None else self.pg.evaluate(code)

    def send(self, cmd):
        self.js('(c) => window.__send(c)', cmd)
        self.pg.wait_for_timeout(80)

    def msgs(self, t):
        return self.js('(t) => window.__msgs(t)', t)

    def clear(self):
        self.js('() => { window.__posted.length = 0; }')

    def state(self):
        # The page's latest state as posted to the app (TenTap state updates carry the bridge state).
        return self.js("""() => {
          const s = window.__posted.filter((m) => m && m.type === 'stateUpdate');
          return s.length ? s[s.length - 1].payload : null;
        }""")

    def tap(self, x, y):
        self.pg.touchscreen.tap(x, y)
        self.pg.wait_for_timeout(120)

    def rect(self, sel, i=0):
        # The first box of the element (an inline chip can wrap onto two lines).
        return self.js('([s, i]) => { const e = document.querySelectorAll(s)[i]; if (!e) return null; const rs = e.getClientRects(); const r = rs.length ? rs[0] : e.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; }', [sel, i])

    def tap_el(self, sel, i=0, dx=0.5, dy=0.5):
        r = self.rect(sel, i)
        assert r, f'no element {sel}[{i}]'
        self.tap(r['x'] + r['w'] * dx, r['y'] + r['h'] * dy)

    def pm(self):
        # The ProseMirror view, from its DOM.
        return "document.querySelector('.ProseMirror').pmViewDesc ? document.querySelector('.ProseMirror').pmViewDesc.view : null"

    def close(self):
        self.b.close()


def report(name):
    print(f'===== {name} =====')
    print('\n'.join(notes))
    fails = sum(1 for n in notes if n.startswith('FAIL'))
    print('FAILS:', fails, 'of', sum(1 for n in notes if not n.startswith('INFO')))
    return fails
