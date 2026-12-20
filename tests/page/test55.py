"""Update 55 on the PDF viewer page: the hidden reader. A PDF's own words come back page by page; a
page with no words of its own (a scanned page) comes back as a JPEG picture for the phone's reader;
a PDF with a password says so; the viewer still opens PDFs as before.
Run from the repo (after npm --prefix pdf-web run build): python3 tests/page/test55.py
Needs Python Playwright, reportlab, Pillow, qpdf and Chrome at /usr/bin/google-chrome. Not run by CI."""
import base64, io, json, os, re, subprocess, sys, tempfile

sys.dont_write_bytecode = True  # no __pycache__ in the repo
sys.path.insert(0, os.path.dirname(__file__))
from lib import check, notes, sync_playwright  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.utils import ImageReader  # noqa: E402
from reportlab.pdfgen import canvas  # noqa: E402

here = os.path.dirname(os.path.abspath(__file__))
work = tempfile.mkdtemp(prefix='celestial-pdf-')

# The viewer page as the app loads it, with a stand-in for the app collecting what it says.
src = open(os.path.join(here, '../../src/notes/pdf/pdfViewerHtml.js'), encoding='utf8').read()
html = json.loads(re.search(r'export const pdfViewerHtml = (".*");\s*$', src, re.S).group(1))
APP = '<script>window.__posted=[];window.ReactNativeWebView={postMessage:(s)=>window.__posted.push(JSON.parse(s))};</script>'
page_file = os.path.join(work, 'viewer.html')
open(page_file, 'w', encoding='utf8').write(html.replace('<head>', '<head>' + APP, 1))

# A PDF: words on page 1, a scanned page (only a picture) on page 2, a few words on page 3, and on
# page 4 a scanned page with a "digitally signed" line printed over it.
scan = Image.new('RGB', (1240, 1754), 'white')
d = ImageDraw.Draw(scan)
for y in range(200, 1500, 90):
    d.rectangle([150, y, 1050, y + 40], fill='black')
buf = io.BytesIO()
scan.save(buf, 'JPEG', quality=80)
pdf_path = os.path.join(work, 'mixed.pdf')
c = canvas.Canvas(pdf_path, pagesize=A4)
c.drawString(72, 760, 'Rate list for paddy 2450 per quintal')
c.drawString(72, 740, 'Second line Mul market')
c.showPage()
c.drawImage(ImageReader(io.BytesIO(buf.getvalue())), 0, 0, width=A4[0], height=A4[1])
c.showPage()
c.drawString(72, 760, 'Third page words about the broker')
c.showPage()
c.drawImage(ImageReader(io.BytesIO(buf.getvalue())), 0, 0, width=A4[0], height=A4[1])
c.drawString(72, 40, 'Digitally signed by Darshit Patel on 2026-12-20 11:20 IST')
c.showPage()
c.save()
locked = os.path.join(work, 'locked.pdf')
subprocess.run(['qpdf', '--encrypt', 'user1', 'owner1', '256', '--', pdf_path, locked], check=True)


def b64(path):
    return base64.b64encode(open(path, 'rb').read()).decode()


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + page_file)
    pg.wait_for_function("() => window.__posted.some((m) => m.type === 'pdf-ready')", timeout=15000)

    def ask(cmd):
        pg.evaluate('(c) => window.celPdf(c)', cmd)

    def wait_for(kind, job):
        pg.wait_for_function(
            '([k, j]) => window.__posted.some((m) => (m.type === k || m.type === "pdf-words-failed") && m.job === j)',
            arg=[kind, job], timeout=30000)
        return pg.evaluate('(j) => window.__posted.filter((m) => m.job === j)', job)

    ask({'cmd': 'words', 'job': 1, 'i': 0, 'n': 1, 'b64': b64(pdf_path), 'minChars': 20, 'maxPictures': 100, 'side': 1200})
    got = wait_for('pdf-words', 1)
    done = [m for m in got if m['type'] == 'pdf-words']
    check(len(done) == 1, 'the reader answers once')
    pages = done[0]['pages'] if done else []
    check(len(pages) == 4, f'four pages of words ({len(pages)})')
    check(len(pages) == 4 and 'paddy 2450' in pages[0] and 'Mul market' in pages[0], 'page 1: its own words, line by line')
    check(len(pages) == 4 and '\n' in pages[0], 'page 1: lines kept apart')
    check(len(pages) == 4 and pages[1] == '', 'page 2 (a scan): no words of its own')
    check(len(pages) == 4 and pages[2] == 'Third page words about the broker', 'page 3: its words')
    check(len(pages) == 4 and pages[3].startswith('Digitally signed'), 'page 4: its printed line')
    check(done and done[0]['pictures'] == [2, 4], f"the scanned pages come back as pictures, the short text page doesn't ({done and done[0]['pictures']})")
    pics = [m for m in got if m['type'] == 'pdf-words-pic']
    check(sorted({m['page'] for m in pics}) == [2, 4], 'picture pieces are for pages 2 and 4')
    pics = [m for m in pics if m['page'] == 2]
    if pics:
        data = b''.join(base64.b64decode(m['b64']) for m in sorted(pics, key=lambda m: m['i']))
        img = Image.open(io.BytesIO(data))
        check(img.format == 'JPEG', 'the picture is a JPEG')
        check(max(img.size) == 1200, f'its long side is the size asked for ({img.size})')
        px = img.convert('L').getpixel((img.size[0] // 2, int(img.size[1] * 0.13)))
        check(px < 100, f'the scanned bars are drawn ({px})')

    # At most maxPictures pages become pictures; the rest still give their (no) words
    ask({'cmd': 'words', 'job': 2, 'i': 0, 'n': 1, 'b64': b64(pdf_path), 'minChars': 20, 'maxPictures': 0})
    got = wait_for('pdf-words', 2)
    check(any(m['type'] == 'pdf-words' and m['pictures'] == [] for m in got), 'no pictures when none are wanted')

    ask({'cmd': 'words', 'job': 3, 'i': 0, 'n': 1, 'b64': b64(locked)})
    got = wait_for('pdf-words', 3)
    failed = [m for m in got if m['type'] == 'pdf-words-failed']
    check(failed and failed[0].get('password') is True, 'a PDF with a password says so')

    # The viewer itself still opens a PDF as before
    ask({'cmd': 'part', 'i': 0, 'n': 1, 'b64': b64(pdf_path)})
    pg.wait_for_function("() => window.__posted.some((m) => m.type === 'pdf-loaded')", timeout=15000)
    loaded = pg.evaluate("() => window.__posted.find((m) => m.type === 'pdf-loaded')")
    check(loaded['pages'] == 4 and loaded['hasText'] is True, 'the viewer opens it: 4 pages, has words')
    check(not errs, f'no page errors {errs[:3]}')
    b.close()

print('\n'.join(notes))
fails = sum(1 for n in notes if n.startswith('FAIL'))
print(f'{len(notes) - fails} passed, {fails} failed')
sys.exit(1 if fails else 0)
