package expo.modules.celestialtext

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.view.View
import android.widget.EditText
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Text helpers. For the description editor, JavaScript keeps the text; this side only shapes how
 * the phone's own text box lays it out (the wrapped lines of a point start under the point's words,
 * not under its tick) and reports where every line sits, so the ticks are drawn over the right lines.
 * For notes, it hands selected words to another app (Ask AI).
 */
class CelestialTextModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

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

    // Opens another app's share screen with the words ready (Ask AI). False when it isn't installed.
    AsyncFunction("sendText") { packageName: String, text: String ->
      val intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
        setPackage(packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        val activity = appContext.currentActivity
        if (activity != null) activity.startActivity(intent) else context.startActivity(intent)
        true
      } catch (e: ActivityNotFoundException) {
        false
      } catch (e: SecurityException) {
        false
      }
    }.runOnQueue(Queues.MAIN)

    // Whether an app is on the phone (the apps asked about are listed in the manifest's queries).
    Function("appInstalled") { packageName: String ->
      try {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(packageName, 0)
        true
      } catch (e: PackageManager.NameNotFoundException) {
        false
      }
    }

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
