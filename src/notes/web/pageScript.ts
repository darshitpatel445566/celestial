/**
 * What Celestial's browser (and the Look up sheet) puts into every web page it shows: our menu for
 * selected words (highlight in a colour, Note, Copy, Look up, Add to note, Share), highlights drawn
 * over the page's text (the browser's own highlight layer: the page itself isn't changed), a small
 * mark on highlights with a note, a tapped highlight's menu (colour, Note, Remove, Add to note), and
 * a small Paste menu for the page's own text boxes (Android's text bar is turned off in our web
 * views). The menus are the same as the PDF viewer's.
 *
 * A tap on the selected words shows their menu; a tap anywhere else lets them go. A selection
 * handle dragged to the top or bottom scrolls the page, and the menu waits until it settles.
 *
 * A highlight is found again by its words and a little of the text before and after them, so it
 * comes back when the page is opened again (if the site still has those words).
 *
 * Plain JavaScript in a string (Hermes doesn't keep function source): no backticks or "${" inside.
 * Messages go to the app as JSON through ReactNativeWebView.postMessage; the app calls
 * window.celWeb(command).
 */
export const PAGE_SCRIPT = String.raw`(function () {
  if (window.__celWeb) return;
  window.__celWeb = true;
  var post = function (m) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {}
  };
  var NAMES = ['yellow', 'green', 'blue', 'pink', 'purple'];
  var PAINT = { yellow: 'rgba(255,205,40,0.5)', green: 'rgba(110,215,100,0.45)', blue: 'rgba(100,160,255,0.4)', pink: 'rgba(255,120,180,0.4)', purple: 'rgba(170,135,255,0.42)' };
  var DOT = { yellow: '#FFD640', green: '#7ED37A', blue: '#76A8FF', pink: '#FF93C2', purple: '#B79BFF' };
  var marks = {};

  // ── Drawing highlights ─────────────────────────────────────────────────────
  var css = NAMES.map(function (c) { return '::highlight(cel-' + c + '){background-color:' + PAINT[c] + ';color:inherit;}'; }).join('') +
    '::highlight(cel-flash){background-color:rgba(255,150,0,0.7);}' +
    '::highlight(cel-find){background-color:rgba(255,201,61,0.5);color:inherit;}' +
    '::highlight(cel-find-on){background-color:rgba(255,140,0,0.8);color:inherit;}';
  try {
    var page = new CSSStyleSheet();
    page.replaceSync(css);
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat([page]);
  } catch (e) {
    var st = document.createElement('style');
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  }
  var canPaint = !!(window.CSS && CSS.highlights && typeof Highlight !== 'undefined');
  function paint() {
    dotsSoon();
    if (!canPaint) return;
    NAMES.forEach(function (c) {
      var ranges = [];
      Object.keys(marks).forEach(function (id) {
        var m = marks[id];
        if (m.range && m.color === c) ranges.push(m.range);
      });
      if (ranges.length) {
        var h = new Highlight();
        ranges.forEach(function (r) { h.add(r); });
        CSS.highlights.set('cel-' + c, h);
      } else CSS.highlights.delete('cel-' + c);
    });
  }

  // ── The page's text, to find words again ───────────────────────────────────
  function textIndex() {
    var nodes = [];
    var raw = '';
    var top = document.body || document.documentElement;
    var walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        var t = p.tagName;
        if (t === 'SCRIPT' || t === 'STYLE' || t === 'NOSCRIPT' || t === 'TEMPLATE' || t === 'TEXTAREA') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) { nodes.push({ n: n, at: raw.length }); raw += n.data; }
    var norm = '';
    var from = [];
    var space = true;
    for (var i = 0; i < raw.length; i++) {
      var ch = raw.charAt(i);
      if (/\s/.test(ch)) {
        if (!space) { norm += ' '; from.push(i); space = true; }
      } else { norm += ch; from.push(i); space = false; }
    }
    return { nodes: nodes, raw: raw, norm: norm, from: from };
  }
  function pointAt(ix, pos) {
    var lo = 0, hi = ix.nodes.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (ix.nodes[mid].at <= pos) lo = mid; else hi = mid - 1;
    }
    var e = ix.nodes[lo];
    return { node: e.n, offset: Math.max(0, Math.min(pos - e.at, e.n.data.length)) };
  }
  function rawOf(ix, node, offset) {
    if (node.nodeType === 3) {
      for (var i = 0; i < ix.nodes.length; i++) if (ix.nodes[i].n === node) return ix.nodes[i].at + offset;
      return null;
    }
    var r = document.createRange();
    r.setStart(node, offset);
    for (var j = 0; j < ix.nodes.length; j++) {
      try { if (r.comparePoint(ix.nodes[j].n, 0) >= 0) return ix.nodes[j].at; } catch (e) {}
    }
    return ix.raw.length;
  }
  function normOf(ix, pos) {
    var lo = 0, hi = ix.from.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (ix.from[mid] < pos) lo = mid + 1; else hi = mid;
    }
    return lo;
  }
  function sameEnd(a, b) { var n = 0; while (n < a.length && n < b.length && a.charAt(a.length - 1 - n) === b.charAt(b.length - 1 - n)) n++; return n; }
  function sameStart(a, b) { var n = 0; while (n < a.length && n < b.length && a.charAt(n) === b.charAt(n)) n++; return n; }
  function find(ix, m) {
    var q = m.quote;
    if (!q || !ix.nodes.length) return null;
    var best = -1, score = -1, at = ix.norm.indexOf(q);
    while (at >= 0) {
      var s = sameEnd(ix.norm.slice(Math.max(0, at - m.prefix.length), at), m.prefix) +
        sameStart(ix.norm.slice(at + q.length, at + q.length + m.suffix.length), m.suffix);
      if (s > score) { score = s; best = at; }
      at = ix.norm.indexOf(q, at + 1);
    }
    if (best < 0) return null;
    var a = pointAt(ix, ix.from[best]);
    var b = pointAt(ix, ix.from[best + q.length - 1] + 1);
    var r = document.createRange();
    try { r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset); } catch (e) { return null; }
    return r;
  }
  var missingTries = 0;
  function anchorAll() {
    var ix = null;
    var missing = [];
    Object.keys(marks).forEach(function (id) {
      var m = marks[id];
      if (m.range && m.range.startContainer.isConnected && !m.range.collapsed) return;
      ix = ix || textIndex();
      m.range = find(ix, m);
      if (!m.range) missing.push(id);
    });
    paint();
    return missing;
  }
  function anchorSoon() {
    var missing = anchorAll();
    if (missing.length && missingTries < 4) {
      missingTries++;
      setTimeout(anchorSoon, [1500, 3000, 6000, 10000][missingTries - 1]);
    } else post({ type: 'web-missing', ids: missing });
  }
  var mutated = null;
  try {
    new MutationObserver(function () {
      clearTimeout(mutated);
      mutated = setTimeout(function () { if (Object.keys(marks).length) anchorAll(); }, 1200);
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  } catch (e) {}

  // ── Our menus (in their own shadow, so the page's styles can't reach them) ──
  var host = document.createElement('div');
  host.id = 'cel-web-ui';
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;';
  var root = host.attachShadow({ mode: 'open' });
  var ui = '.menu{position:fixed;display:none;flex-direction:column;gap:2px;padding:6px;border-radius:16px;background:#1d1b3a;' +
    'box-shadow:0 8px 24px rgba(0,0,0,.25);font:500 15px/1.2 system-ui,-apple-system,Roboto,sans-serif;color:#fff;-webkit-user-select:none;user-select:none;max-width:calc(100vw - 16px);box-sizing:border-box}' +
    '.menu.shown{display:flex}.row{display:flex;align-items:center;justify-content:center;gap:2px}' +
    'button{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 10px;border:0;border-radius:10px;background:transparent;color:#fff;font:inherit}' +
    'button:active{background:rgba(255,255,255,.14)}.dot{width:30px;height:30px;min-height:30px;padding:0;margin:4px 5px;border-radius:15px;border:2px solid rgba(255,255,255,.2)}' +
    '.dot.on{border-color:#fff;box-shadow:0 0 0 2px #1d1b3a inset}svg{width:20px;height:20px;flex:none}' +
    '.ndot{position:fixed;width:27px;height:27px;min-height:0;margin:0;padding:7px;border:0;border-radius:14px;background:transparent}' +
    '.ndot i{display:block;width:13px;height:13px;box-sizing:border-box;border-radius:7px;border:2px solid #fff;box-shadow:0 1px 3px rgba(29,27,58,.35)}';
  try {
    var shadowSheet = new CSSStyleSheet();
    shadowSheet.replaceSync(ui);
    root.adoptedStyleSheets = [shadowSheet];
  } catch (e) {
    var st2 = document.createElement('style');
    st2.textContent = ui;
    root.appendChild(st2);
  }
  var ICON = {
    memo: 'M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v14h9v-5a1 1 0 0 1 1-1h4V5H5Zm11 10v3.6l3.6-3.6H16ZM7 8h10v2H7V8Zm0 4h6v2H7v-2Z',
    quote: 'M5 3h10l4 4v6h-2V8h-3V5H5v14h7v2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm1 6h6v2H6V9Zm0 4h6v2H6v-2Zm12 2h2v3h3v2h-3v3h-2v-3h-3v-2h3v-3Z',
    copy: 'M8 3h11a2 2 0 0 1 2 2v12h-2V5H8V3ZM5 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h10V9H5Z',
    look: 'M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3Zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
    share: 'M18 3a3 3 0 1 1-2.2 5l-7 4a3 3 0 0 1 0 1.9l7 4A3 3 0 1 1 15 20l-7-4a3 3 0 1 1 0-4.1l7-4A3 3 0 0 1 18 3Z',
    remove: 'M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Zm3 2v8h2v-8H9Zm4 0v8h2v-8h-2Z',
    paste: 'M9 2h6a1 1 0 0 1 1 1v1h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V3a1 1 0 0 1 1-1Zm1 2v2h4V4h-4ZM6 6v14h12V6h-2v2H8V6H6Z',
    all: 'M4 4h4v2H6v2H4V4Zm12 0h4v4h-2V6h-2V4ZM4 16h2v2h2v2H4v-4Zm14 0h2v4h-4v-2h2v-2ZM9 9h6v6H9V9Z',
    cut: 'M6 3a3 3 0 0 1 2.7 4.3L12 10.6l6.6-6.6H21L13.4 12l7.6 8h-2.4L12 13.4l-3.3 3.3A3 3 0 1 1 7.3 15.3L10.6 12 7.3 8.7A3 3 0 1 1 6 3Zm0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm0 12a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z'
  };
  function btn(act, icon, label) {
    return '<button type="button" data-act="' + act + '"><svg viewBox="0 0 24 24"><path fill="currentColor" d="' + ICON[icon] + '"/></svg><span>' + label + '</span></button>';
  }
  function dots(current) {
    return NAMES.map(function (c) {
      return '<button type="button" class="dot' + (c === current ? ' on' : '') + '" data-color="' + c + '" style="background:' + DOT[c] + '" aria-label="' + c + '"></button>';
    }).join('');
  }
  // The same menus as the PDF viewer's: colours / Note, Copy, Look up / Add to note, Share.
  var selMenu = document.createElement('div');
  selMenu.className = 'menu';
  selMenu.innerHTML = '<div class="row">' + dots(null) + '</div><div class="row">' + btn('note', 'memo', 'Note') + btn('copy', 'copy', 'Copy') + btn('look', 'look', 'Look up') + '</div>' +
    '<div class="row">' + btn('quote', 'quote', 'Add to note') + btn('share', 'share', 'Share') + '</div>';
  var hlMenu = document.createElement('div');
  hlMenu.className = 'menu';
  var fieldMenu = document.createElement('div');
  fieldMenu.className = 'menu';
  var dotsBox = document.createElement('div');
  root.appendChild(dotsBox);
  root.appendChild(selMenu);
  root.appendChild(hlMenu);
  root.appendChild(fieldMenu);
  function attach() { if (!host.isConnected) document.documentElement.appendChild(host); }
  attach();
  [selMenu, hlMenu, fieldMenu, dotsBox].forEach(function (m) {
    // Keep the page's selection when a button is pressed.
    m.addEventListener('mousedown', function (e) { e.preventDefault(); });
    m.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
  });
  function hide(m) { m.classList.remove('shown'); }
  function hideAll() { hide(selMenu); hide(hlMenu); hide(fieldMenu); }
  /** Above the words when there's room, else below them (room for the handles), else at the bottom. */
  function place(menu, first, last) {
    attach();
    menu.classList.add('shown');
    menu.style.visibility = 'hidden';
    // Measured with the whole width free (where it was last time could squeeze its words).
    menu.style.left = '0px';
    var w = menu.offsetWidth, h = menu.offsetHeight;
    var cx = (Math.min(first.left, last.left) + Math.max(first.right, last.right)) / 2;
    var left = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2));
    var top = first.top - h - 12;
    if (top < 8) top = last.bottom + 40;
    if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 12);
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.visibility = 'visible';
  }

  // ── A small mark on highlights with a note (tap it to read the note) ────────
  var dotsRaf = 0;
  function placeDots() {
    dotsRaf = 0;
    while (dotsBox.firstChild) dotsBox.removeChild(dotsBox.firstChild);
    Object.keys(marks).forEach(function (id) {
      var m = marks[id];
      if (!m.note || !m.range) return;
      var rects = m.range.getClientRects();
      if (!rects.length) return;
      var r = rects[rects.length - 1];
      if (r.bottom < 0 || r.top > innerHeight) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ndot';
      b.setAttribute('aria-label', 'Read the note');
      b.style.left = Math.round(r.right - 13) + 'px';
      b.style.top = Math.round(r.top - 14) + 'px';
      b.__id = id;
      var i = document.createElement('i');
      i.style.background = DOT[m.color] || DOT.yellow;
      b.appendChild(i);
      dotsBox.appendChild(b);
    });
  }
  function dotsSoon() { if (!dotsRaf) dotsRaf = requestAnimationFrame(placeDots); }
  dotsBox.addEventListener('click', function (e) {
    var b = e.target.closest('.ndot');
    if (!b || !b.__id) return;
    e.preventDefault();
    hideAll();
    post({ type: 'web-note', id: b.__id });
  });
  addEventListener('resize', dotsSoon);

  // ── A selection handle dragged to the top or bottom scrolls the page ───────
  var ZONE = 56, edgeRaf = 0, edgeDy = 0, edgeUntil = 0;
  function edgeStop() { edgeDy = 0; if (edgeRaf) cancelAnimationFrame(edgeRaf); edgeRaf = 0; }
  function edgeStep() {
    edgeRaf = 0;
    if (!edgeDy || Date.now() > edgeUntil) return;
    var before = scrollY;
    try { scrollBy({ top: edgeDy, left: 0, behavior: 'instant' }); } catch (e) { scrollBy(0, edgeDy); }
    if (scrollY === before) return;
    edgeRaf = requestAnimationFrame(edgeStep);
  }
  function edgeSpeed(into) { var k = Math.min(1, Math.max(0, into / ZONE)); return Math.round(3 + 15 * k * k); }
  function edgeFollow(r) {
    var cy = (r.top + r.bottom) / 2;
    if (cy < 0 || cy > innerHeight) { edgeStop(); return; }
    var down = r.bottom - (innerHeight - ZONE), up = ZONE - r.top;
    edgeDy = down > 0 ? edgeSpeed(down) : up > 0 ? -edgeSpeed(up) : 0;
    edgeUntil = Date.now() + 450;
    if (!edgeDy) { edgeStop(); return; }
    if (!edgeRaf) edgeRaf = requestAnimationFrame(edgeStep);
  }
  /** Where one end of the words is on screen. */
  function endBox(range, which) {
    var r = document.createRange();
    try {
      if (which === 'start') r.setStart(range.startContainer, range.startOffset); else r.setStart(range.endContainer, range.endOffset);
      r.collapse(true);
    } catch (e) { return null; }
    var own = r.getClientRects();
    for (var i = 0; i < own.length; i++) if (own[i].height > 0) return own[i];
    var lines = range.getClientRects();
    return lines.length ? lines[which === 'start' ? 0 : lines.length - 1] : null;
  }

  // ── Selected words ─────────────────────────────────────────────────────────
  function editable(node) {
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el) return null;
    var f = el.closest('input, textarea, [contenteditable=""], [contenteditable="true"]');
    return f;
  }
  function selected() {
    var sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    if (editable(sel.anchorNode)) return null;
    var r = sel.getRangeAt(0);
    if (!r.toString().trim()) return null;
    return r;
  }
  function showSelMenu() {
    var r = selected();
    if (!r) { hide(selMenu); return; }
    var rects = r.getClientRects();
    if (!rects.length) return;
    hide(hlMenu);
    place(selMenu, rects[0], rects[rects.length - 1]);
  }
  var touchDown = 0, lastTouchEnd = 0, lastSelChange = 0, handleDrag = false, quietSelUntil = 0, prevEnds = null, selTimer = null;
  /** The menu shows once the words stop changing (a handle being dragged waits until it settles). */
  function scheduleSel(delay) {
    clearTimeout(selTimer);
    selTimer = setTimeout(function () {
      if (touchDown) return;
      var quiet = Date.now() - lastSelChange;
      if (handleDrag && quiet < 600) { scheduleSel(600 - quiet); return; }
      handleDrag = false;
      showSelMenu();
    }, delay);
  }
  addEventListener('touchstart', function (e) { touchDown = e.touches.length; edgeStop(); }, { passive: true, capture: true });
  function touchUp(e) {
    touchDown = e.touches.length;
    lastTouchEnd = Date.now();
    if (!touchDown && selected()) scheduleSel(220);
  }
  addEventListener('touchend', touchUp, { passive: true, capture: true });
  addEventListener('touchcancel', touchUp, { passive: true, capture: true });
  document.addEventListener('selectionchange', function () {
    var now = Date.now();
    lastSelChange = now;
    hide(selMenu);
    var sel = getSelection();
    var r = sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    // Words changing with no finger on the page: Android keeps a dragged handle's touches to itself.
    var dragged = !!r && !touchDown && now - lastTouchEnd > 350 && now > quietSelUntil;
    if (dragged) {
      handleDrag = true;
      var p = prevEnds;
      var sm = !!p && (p.sc !== r.startContainer || p.so !== r.startOffset);
      var em = !!p && (p.ec !== r.endContainer || p.eo !== r.endOffset);
      var fa = sel.focusNode === r.startContainer && sel.focusOffset === r.startOffset;
      var box = endBox(r, sm && !em ? 'start' : em && !sm ? 'end' : fa ? 'start' : 'end');
      if (box) edgeFollow(box);
    }
    prevEnds = r ? { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset } : null;
    scheduleSel(dragged ? 600 : 220);
  });
  addEventListener('scroll', function () {
    hideAll();
    dotsSoon();
    scheduleSel(250);
  }, { passive: true, capture: true });

  // A tap on the selected words shows their menu (they stay selected); a tap anywhere else lets them go.
  function onRange(range, x, y) {
    var rects = range.getClientRects();
    for (var i = 0; i < rects.length; i++) {
      var q = rects[i];
      if ((q.width >= 1 || q.height >= 1) && x >= q.left - 8 && x <= q.right + 8 && y >= q.top - 6 && y <= q.bottom + 6) return true;
    }
    return false;
  }
  var tapDown = null, blockClickUntil = 0;
  addEventListener('pointerdown', function (e) {
    if (!e.isPrimary || (e.composedPath && e.composedPath().indexOf(host) >= 0)) { tapDown = null; return; }
    var r = selected();
    tapDown = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId, sel: r ? r.cloneRange() : null };
  }, true);
  addEventListener('pointerup', function (e) {
    var d = tapDown;
    tapDown = null;
    if (!d || !d.sel || e.pointerId !== d.id || Math.abs(e.clientX - d.x) > 10 || Math.abs(e.clientY - d.y) > 10 || Date.now() - d.t > 500) return;
    if (onRange(d.sel, e.clientX, e.clientY)) {
      // Not a click on whatever is under the words (a link).
      blockClickUntil = Date.now() + 600;
      var kept = d.sel;
      setTimeout(function () {
        var s = getSelection();
        if (s && (s.isCollapsed || !s.rangeCount)) { quietSelUntil = Date.now() + 400; s.removeAllRanges(); s.addRange(kept); }
        clearTimeout(selTimer);
        handleDrag = false;
        showSelMenu();
      }, 40);
    } else {
      try { getSelection().removeAllRanges(); } catch (e2) {}
      hide(selMenu);
    }
  }, true);
  addEventListener('click', function (e) {
    if (Date.now() < blockClickUntil && !(e.composedPath && e.composedPath().indexOf(host) >= 0)) {
      blockClickUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  function newId() { return 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  /** The selected words as a highlight: its words and a little text before and after. */
  function anchorOfSelection() {
    var r = selected();
    if (!r) return null;
    var ix = textIndex();
    var s = rawOf(ix, r.startContainer, r.startOffset);
    var e = rawOf(ix, r.endContainer, r.endOffset);
    if (s === null || e === null || e <= s) return null;
    var ns = normOf(ix, s), ne = normOf(ix, e);
    while (ns < ne && ix.norm.charAt(ns) === ' ') ns++;
    while (ne > ns && ix.norm.charAt(ne - 1) === ' ') ne--;
    var quote = ix.norm.slice(ns, ne);
    if (!quote) return null;
    var range = find(ix, { quote: quote, prefix: ix.norm.slice(Math.max(0, ns - 32), ns), suffix: ix.norm.slice(ne, ne + 32) }) || r.cloneRange();
    return { quote: quote, prefix: ix.norm.slice(Math.max(0, ns - 32), ns), suffix: ix.norm.slice(ne, ne + 32), range: range };
  }
  /** then: 'none', 'note' (write a note on it next) or 'quote' (into a note). */
  function highlight(color, then) {
    var a = anchorOfSelection();
    if (!a) return;
    var id = newId();
    marks[id] = { id: id, quote: a.quote, prefix: a.prefix, suffix: a.suffix, color: color, note: false, range: a.range };
    paint();
    try { getSelection().removeAllRanges(); } catch (e) {}
    hideAll();
    post({ type: 'web-new', id: id, quote: a.quote, prefix: a.prefix, suffix: a.suffix, color: color, then: then });
  }
  selMenu.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    e.preventDefault();
    var color = b.getAttribute('data-color');
    if (color) { highlight(color, 'none'); return; }
    var act = b.getAttribute('data-act');
    var r = selected();
    var text = r ? r.toString().replace(/\s+/g, ' ').trim() : '';
    if (act === 'quote') { highlight('yellow', 'quote'); return; }
    if (act === 'note') { highlight('yellow', 'note'); return; }
    hideAll();
    if (!text) return;
    if (act === 'copy') post({ type: 'web-copy', text: text });
    else if (act === 'look') post({ type: 'web-lookup', text: text });
    else if (act === 'share') post({ type: 'web-share', text: text });
    if (act === 'copy') { try { getSelection().removeAllRanges(); } catch (e2) {} }
  });

  // ── Tapping a highlight ────────────────────────────────────────────────────
  var current = null;
  function markAt(x, y) {
    var ids = Object.keys(marks);
    for (var i = ids.length - 1; i >= 0; i--) {
      var m = marks[ids[i]];
      if (!m.range) continue;
      var rects = m.range.getClientRects();
      for (var j = 0; j < rects.length; j++) {
        var q = rects[j];
        if (x >= q.left - 2 && x <= q.right + 2 && y >= q.top - 2 && y <= q.bottom + 2) return m;
      }
    }
    return null;
  }
  function showHlMenu(m) {
    hlMenu.innerHTML = '<div class="row">' + dots(m.color) + '</div><div class="row">' + btn('note', 'memo', m.note ? 'Read note' : 'Note') + btn('remove', 'remove', 'Remove') + '</div>' +
      '<div class="row">' + btn('quote', 'quote', 'Add to note') + '</div>';
    var rects = m.range.getClientRects();
    if (!rects.length) return;
    hide(selMenu);
    place(hlMenu, rects[0], rects[rects.length - 1]);
  }
  document.addEventListener('click', function (e) {
    if (e.composedPath && e.composedPath().indexOf(host) >= 0) return;
    var t = e.target;
    if (t && t.closest && t.closest('a[href], button, input, textarea, select, label, summary, [role=button], [contenteditable=""], [contenteditable="true"]')) { hide(hlMenu); return; }
    var sel = getSelection();
    if (sel && !sel.isCollapsed) return;
    var m = markAt(e.clientX, e.clientY);
    if (!m) { hide(hlMenu); current = null; return; }
    current = m;
    showHlMenu(m);
  }, true);
  hlMenu.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || !current) return;
    e.preventDefault();
    var m = current;
    var color = b.getAttribute('data-color');
    hide(hlMenu);
    current = null;
    if (color) {
      m.color = color;
      paint();
      post({ type: 'web-color', id: m.id, color: color });
      return;
    }
    var act = b.getAttribute('data-act');
    if (act === 'remove') {
      delete marks[m.id];
      paint();
      post({ type: 'web-remove', id: m.id });
    } else if (act === 'note') post({ type: 'web-note', id: m.id });
    else if (act === 'quote') post({ type: 'web-quote', id: m.id });
  });

  // ── The page's own text boxes: Paste (Android's bar is off in our web views) ──
  var fieldOf = null;
  function showFieldMenu() {
    var f = editable(document.activeElement);
    if (!f) return;
    fieldOf = f;
    var hasSel = false;
    if (typeof f.selectionStart === 'number' && f.selectionEnd > f.selectionStart) hasSel = true;
    else { var sel = getSelection(); hasSel = !!(sel && !sel.isCollapsed); }
    fieldMenu.innerHTML = '<div class="row">' + (hasSel ? btn('cut', 'cut', 'Cut') + btn('fcopy', 'copy', 'Copy') : '') + btn('paste', 'paste', 'Paste') + btn('all', 'all', 'Select all') + '</div>';
    var r = f.getBoundingClientRect();
    place(fieldMenu, r, r);
  }
  function fieldText(f) {
    if (typeof f.selectionStart === 'number') return f.value.slice(f.selectionStart, f.selectionEnd);
    var sel = getSelection();
    return sel ? sel.toString() : '';
  }
  fieldMenu.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || !fieldOf) return;
    e.preventDefault();
    var act = b.getAttribute('data-act');
    var f = fieldOf;
    hide(fieldMenu);
    try { f.focus(); } catch (e2) {}
    if (act === 'paste') post({ type: 'web-paste' });
    else if (act === 'all') { if (f.select) f.select(); else document.execCommand('selectAll'); }
    else if (act === 'fcopy' || act === 'cut') {
      var t = fieldText(f);
      if (t) post({ type: 'web-copy', text: t });
      if (act === 'cut') document.execCommand('delete');
    }
  });
  window.celNativeMenu = function (shown) {
    if (!shown) { hide(fieldMenu); return; }
    setTimeout(function () { if (editable(document.activeElement)) showFieldMenu(); }, 60);
  };

  // ── The app's commands ─────────────────────────────────────────────────────
  function flash(r) {
    if (!canPaint) return;
    CSS.highlights.set('cel-flash', new Highlight(r));
    setTimeout(function () { CSS.highlights.delete('cel-flash'); }, 1400);
  }
  // ── Reading: the reader's own scroll down tells the app to tuck its bars away; a good scroll back
  // up in one go, or the top of the page, brings them back. Only a finger counts (and the fling after
  // it): the page moving by itself (a resize, its own script) leaves the bars as they are, so they
  // stay away when the scrolling stops. Each stretch says so once; the app keeps the bars' state.
  // Down 40 and up 150 are screen points (a finger's move), whatever the page's zoom.
  var rd = { touching: false, flingUntil: 0, quietUntil: 0, last: null, turnAt: 0, dir: 0, el: null, said: 0 };
  function rdPos(t) {
    var root = document.scrollingElement || document.documentElement;
    if (!t || t === document || t === root || t === document.body) return { el: null, y: root ? root.scrollTop : scrollY };
    // A page that scrolls a big box of its own instead of itself (some web apps)
    if (t.nodeType === 1 && t.clientHeight >= innerHeight * 0.5) return { el: t, y: t.scrollTop };
    return null;
  }
  function rdTell(on, said) {
    if (rd.said === said) return;
    rd.said = said;
    post({ type: 'web-reading', on: on });
  }
  addEventListener('touchstart', function () { rd.touching = true; rd.last = null; }, { passive: true, capture: true });
  function rdLift(e) {
    rd.touching = e.touches.length > 0;
    if (!rd.touching) rd.flingUntil = Date.now() + 160;
  }
  addEventListener('touchend', rdLift, { passive: true, capture: true });
  addEventListener('touchcancel', rdLift, { passive: true, capture: true });
  addEventListener('resize', function () { rd.quietUntil = Date.now() + 400; rd.last = null; }, { passive: true });
  addEventListener('scroll', function (e) {
    var p = rdPos(e.target);
    if (!p) return;
    var now = Date.now();
    var mine = rd.touching || now <= rd.flingUntil;
    if (mine && !rd.touching) rd.flingUntil = now + 160;
    if (!mine || now < rd.quietUntil || rd.last === null || p.el !== rd.el) {
      rd.el = p.el; rd.last = p.y; rd.turnAt = p.y; rd.dir = 0; rd.said = 0;
      return;
    }
    var d = p.y - rd.last;
    if (!d) return;
    var dir = d > 0 ? 1 : -1;
    if (dir !== rd.dir) { rd.dir = dir; rd.turnAt = rd.last; rd.said = 0; }
    rd.last = p.y;
    // Distances as the finger moves on the screen: a zoomed-out page (a desktop site) scrolls more of
    // its own pixels for the same move, so its pixels count for less.
    var k = (window.visualViewport && visualViewport.scale) || 1;
    if (!p.el && p.y <= 4) rdTell(false, -1);
    else if (dir > 0 && (p.y - rd.turnAt) * k >= 40) rdTell(true, 1);
    else if (dir < 0 && (rd.turnAt - p.y) * k >= 150) rdTell(false, -1);
  }, { passive: true, capture: true });

  // ── Find on this page: every match painted (no selection, so no menu), the current one stronger ──
  var findHits = [], findAt = -1, findQ = '';
  function findClear() {
    findHits = []; findAt = -1; findQ = '';
    if (canPaint) { CSS.highlights.delete('cel-find'); CSS.highlights.delete('cel-find-on'); }
  }
  function findAll(q) {
    var needle = q.toLowerCase(), hits = [];
    var walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentElement;
        if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode()) && hits.length < 1000) {
      var t = n.nodeValue.toLowerCase(), i = t.indexOf(needle);
      while (i >= 0 && hits.length < 1000) {
        var r = document.createRange();
        r.setStart(n, i); r.setEnd(n, i + needle.length);
        if (r.getClientRects().length) hits.push(r);
        i = t.indexOf(needle, i + needle.length);
      }
    }
    return hits;
  }
  function findRun(q, step) {
    q = String(q || '');
    if (!q.trim()) { findClear(); post({ type: 'web-find', index: 0, count: 0 }); return; }
    if (q !== findQ) {
      findQ = q;
      findHits = findAll(q);
      // Start at the first match on screen or below it.
      findAt = 0;
      for (var k = 0; k < findHits.length; k++) { if (findHits[k].getBoundingClientRect().bottom >= 0) { findAt = k; break; } }
      step = 0;
    }
    if (findHits.length) findAt = (findAt + step + findHits.length) % findHits.length;
    if (canPaint) {
      var all = new Highlight();
      findHits.forEach(function (h) { all.add(h); });
      CSS.highlights.set('cel-find', all);
      if (findHits[findAt]) CSS.highlights.set('cel-find-on', new Highlight(findHits[findAt]));
      else CSS.highlights.delete('cel-find-on');
    }
    var on = findHits[findAt];
    if (on) {
      var b = on.getBoundingClientRect();
      if (b.top < 60 || b.bottom > innerHeight - 160) scrollBy({ top: b.top - innerHeight / 3, behavior: 'smooth' });
    }
    post({ type: 'web-find', index: findHits.length ? findAt : 0, count: findHits.length });
  }

  window.celWeb = function (c) {
    try {
      if (c.cmd === 'find') {
        findRun(c.q, c.step || 0);
      } else if (c.cmd === 'marks') {
        marks = {};
        (c.items || []).forEach(function (m) {
          marks[m.id] = { id: m.id, quote: m.quote, prefix: m.prefix || '', suffix: m.suffix || '', color: m.color || 'yellow', note: !!m.note, range: null };
        });
        missingTries = 0;
        anchorSoon();
      } else if (c.cmd === 'note') {
        if (marks[c.id]) { marks[c.id].note = !!c.has; dotsSoon(); }
      } else if (c.cmd === 'scrollTo') {
        var m = marks[c.id];
        if (m && !m.range) anchorAll();
        if (m && m.range) {
          var q = m.range.getBoundingClientRect();
          scrollBy({ top: q.top - innerHeight / 3, behavior: 'smooth' });
          flash(m.range);
        }
      } else if (c.cmd === 'insert') {
        if (fieldOf) { try { fieldOf.focus(); } catch (e) {} }
        document.execCommand('insertText', false, c.text);
      }
    } catch (e) {}
  };

  // ── Which page this is (pages that change without loading tell us too) ─────
  var last = '';
  function tell() {
    var now = location.href.split('#')[0] + '\n' + document.title;
    if (now === last) return;
    last = now;
    post({ type: 'web-page', url: location.href, title: document.title || '' });
  }
  tell();
  setInterval(tell, 1000);
})();
true;`;
