package expo.modules.celestialtext

import android.view.View
import android.widget.EditText
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Text helpers for the description editor. JavaScript keeps the text; this side only shapes how the
 * phone's own text box lays it out (the wrapped lines of a point start under the point's words, not
 * under its tick) and reports where every line sits, so the ticks are drawn over the right lines.
 */
class CelestialTextModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CelestialText")

    Events("onLines")

    AsyncFunction("attachPoints") { viewTag: Int ->
      val edit = find(viewTag) ?: return@AsyncFunction false
      PointLayout.attach(edit) { body -> sendEvent("onLines", body + ("tag" to viewTag)) }
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("detachPoints") { viewTag: Int ->
      val edit = find(viewTag) ?: return@AsyncFunction false
      PointLayout.detach(edit)
      true
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      PointLayout.detachAll()
    }
  }

  private fun find(viewTag: Int): EditText? =
    try {
      appContext.findView<View>(viewTag) as? EditText
    } catch (e: Exception) {
      null
    }
}
