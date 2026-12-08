package expo.modules.celestialtext

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.text.Editable
import android.text.Layout
import android.text.Spanned
import android.text.TextPaint
import android.text.TextWatcher
import android.text.style.LeadingMarginSpan
import android.text.style.MetricAffectingSpan
import android.view.View
import android.view.ViewTreeObserver
import android.widget.EditText
import java.lang.ref.WeakReference
import java.util.WeakHashMap
import kotlin.math.ceil

/** The wrapped lines of a point start where its words start (the first line starts with the tick's marker). */
internal class PointIndent(val rest: Int) : LeadingMarginSpan {
  override fun getLeadingMargin(first: Boolean): Int = if (first) 0 else rest

  override fun drawLeadingMargin(
    c: Canvas,
    p: Paint,
    x: Int,
    dir: Int,
    top: Int,
    baseline: Int,
    bottom: Int,
    text: CharSequence,
    start: Int,
    end: Int,
    first: Boolean,
    layout: Layout?,
  ) {
    // Nothing to draw: the tick is drawn by the app over the marker.
  }
}

internal object PointLayout {
  private val attached = WeakHashMap<EditText, Points>()

  fun attach(edit: EditText, send: (Map<String, Any?>) -> Unit) {
    detach(edit)
    val points = Points(edit, send)
    attached[edit] = points
    points.start()
  }

  fun detach(edit: EditText) {
    attached.remove(edit)?.stop()
  }

  fun detachAll() {
    for (points in attached.values.toList()) points.stop()
    attached.clear()
  }

  /**
   * Length of a point's marker at the start of a line: two figure spaces in front for a subpoint,
   * then an em quad and an em space in either order (their order says ticked or not). 0 = not a point.
   */
  fun markerLength(s: CharSequence, from: Int, to: Int): Int {
    var i = from
    if (to - i >= 2 && s[i] == '\u2007' && s[i + 1] == '\u2007') i += 2
    if (to - i >= 2) {
      val a = s[i]
      val b = s[i + 1]
      if ((a == '\u2001' && b == '\u2003') || (a == '\u2003' && b == '\u2001')) return i + 2 - from
    }
    return 0
  }
}

/**
 * One description text box. A watcher on its text keeps the point indents right after every change,
 * also the ones made by JavaScript (React Native's own listeners skip those); before each frame the
 * lines are read from the text box's layout and sent when they changed.
 */
internal class Points(edit: EditText, private val send: (Map<String, Any?>) -> Unit) :
  TextWatcher,
  ViewTreeObserver.OnPreDrawListener,
  View.OnAttachStateChangeListener {
  // Weak: the list of attached text boxes must not keep a closed screen's text box alive.
  private val box = WeakReference(edit)
  private var watched: Editable? = null
  private var observer: ViewTreeObserver? = null
  private var lastReport = 0L
  private var reported = false
  private val bounds = Rect()

  fun start() {
    val edit = box.get() ?: return
    watch()
    edit.addOnAttachStateChangeListener(this)
    if (edit.isAttachedToWindow) listen()
    edit.invalidate()
  }

  fun stop() {
    box.get()?.removeOnAttachStateChangeListener(this)
    unlisten()
    watched?.let { text ->
      text.removeSpan(this)
      for (span in text.getSpans(0, text.length, PointIndent::class.java)) text.removeSpan(span)
    }
    watched = null
  }

  // The watcher sits on the text itself, so it hears every change, wherever it comes from.
  private fun watch() {
    val text = box.get()?.text ?: return
    if (text === watched) return
    watched?.removeSpan(this)
    watched = text
    text.setSpan(this, 0, text.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    indent(text)
  }

  private fun listen() {
    if (observer?.isAlive == true) return
    val edit = box.get() ?: return
    observer = edit.viewTreeObserver.also { it.addOnPreDrawListener(this) }
  }

  private fun unlisten() {
    observer?.let { if (it.isAlive) it.removeOnPreDrawListener(this) }
    observer = null
  }

  override fun onViewAttachedToWindow(v: View) {
    listen()
  }

  override fun onViewDetachedFromWindow(v: View) {
    unlisten()
  }

  override fun beforeTextChanged(s: CharSequence, start: Int, count: Int, after: Int) {}

  override fun onTextChanged(s: CharSequence, start: Int, before: Int, count: Int) {}

  override fun afterTextChanged(s: Editable) {
    // (React Native copies the text, with this watcher on it, for measuring; only the real text counts.)
    if (s === watched) indent(s)
  }

  override fun onPreDraw(): Boolean {
    val edit = box.get() ?: return true
    return try {
      // A new text object (text cleared and set again): watch that one instead.
      val changed = edit.text !== watched
      if (changed) watch()
      report()
      // Indents changed just now: lay out again before drawing, so no frame shows the old lines.
      !changed
    } catch (e: Exception) {
      true
    }
  }

  /** Puts an indent on every point paragraph and takes it off everything else. True when anything changed. */
  private fun indent(s: Editable): Boolean {
    val paint = box.get()?.paint ?: return false
    val want = ArrayList<IntArray>()
    var start = 0
    val n = s.length
    while (start <= n) {
      var nl = start
      while (nl < n && s[nl] != '\n') nl++
      val m = PointLayout.markerLength(s, start, nl)
      if (m > 0) {
        val end = if (nl < n) nl + 1 else n
        val px = ceil(Layout.getDesiredWidth(s, start, start + m, paint)).toInt()
        want.add(intArrayOf(start, end, px))
      }
      if (nl >= n) break
      start = nl + 1
    }
    val have = s.getSpans(0, n, PointIndent::class.java)
    val kept = HashSet<PointIndent>()
    val missing = ArrayList<IntArray>()
    for (w in want) {
      val same = have.firstOrNull {
        it !in kept && s.getSpanStart(it) == w[0] && s.getSpanEnd(it) == w[1] && it.rest == w[2]
      }
      if (same != null) kept.add(same) else missing.add(w)
    }
    var changed = false
    for (span in have) {
      if (span !in kept) {
        s.removeSpan(span)
        changed = true
      }
    }
    for (w in missing) {
      // Exclusive at both ends: React Native carries these over when it sets text that is the same there.
      s.setSpan(PointIndent(w[2]), w[0], w[1], Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      changed = true
    }
    return changed
  }

  /** Where each line of the text box sits (in dp, inside its padding), sent only when something moved. */
  private fun report() {
    val edit = box.get() ?: return
    val layout = edit.layout ?: return
    val text = edit.text ?: return
    val count = layout.lineCount
    val density = edit.resources.displayMetrics.density
    val from = ArrayList<Int>(count)
    val top = ArrayList<Double>(count)
    val height = ArrayList<Double>(count)
    val baseline = ArrayList<Double>(count)
    val left = ArrayList<Double>(count)
    val width = ArrayList<Double>(count)
    var hash = text.length.toLong() * 31 + count
    for (i in 0 until count) {
      val start = layout.getLineStart(i)
      val t = layout.getLineTop(i)
      val b = layout.getLineBottom(i)
      val base = layout.getLineBaseline(i)
      val l = layout.getLineLeft(i)
      val r = layout.getLineRight(i)
      from.add(start)
      top.add(t / density.toDouble())
      height.add((b - t) / density.toDouble())
      baseline.add(base / density.toDouble())
      left.add(l / density.toDouble())
      width.add((r - l) / density.toDouble())
      hash = hash * 1_000_003 + start
      hash = hash * 1_000_003 + t
      hash = hash * 1_000_003 + b
      hash = hash * 1_000_003 + l.toLong()
      hash = hash * 1_000_003 + r.toLong()
    }
    val content = layout.height + edit.compoundPaddingTop + edit.compoundPaddingBottom
    hash = hash * 1_000_003 + content
    if (reported && hash == lastReport) return
    reported = true
    lastReport = hash
    send(
      mapOf(
        "length" to text.length,
        "from" to from,
        "top" to top,
        "height" to height,
        "baseline" to baseline,
        "left" to left,
        "width" to width,
        "xHeight" to xHeight(edit, text) / density.toDouble(),
        "contentHeight" to content / density.toDouble(),
      )
    )
  }

  /** Height of a small "x" in the text's own font (React Native sets the font on the text, not the box). */
  private fun xHeight(edit: EditText, text: Editable): Double {
    val paint = TextPaint(edit.paint)
    if (text.isNotEmpty()) {
      for (span in text.getSpans(0, 1, MetricAffectingSpan::class.java)) span.updateMeasureState(paint)
    }
    paint.getTextBounds("x", 0, 1, bounds)
    return bounds.height().toDouble()
  }
}
