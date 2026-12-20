package expo.modules.celestialassist

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.voice.VoiceInteractionService
import android.speech.RecognitionService
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/** What a hold of the power button caught, kept until the app takes it (it may be starting). */
internal object Capture {
  private const val PREFS = "celestial_assist"
  private const val KEY = "capture"
  private const val SPEECH = "speech"
  private const val FRESH_MS = 2 * 60_000L

  /** The module, while the app runs: told at once. */
  var onSaved: (() -> Unit)? = null

  fun save(ctx: Context, o: JSONObject) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, o.toString()).commit()
    try {
      onSaved?.invoke()
    } catch (_: Exception) {
    }
  }

  fun take(ctx: Context): Map<String, Any?>? {
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY, null) ?: return null
    prefs.edit().remove(KEY).commit()
    val o = try {
      JSONObject(raw)
    } catch (_: Exception) {
      return null
    }
    if (System.currentTimeMillis() - o.optLong("at") > FRESH_MS) return null
    fun text(k: String) = o.optString(k).ifEmpty { null }
    return mapOf(
      "url" to text("url"),
      "pkg" to text("pkg"),
      "app" to text("app"),
      "shot" to text("shot"),
      "width" to o.optInt("width"),
      "height" to o.optInt("height"),
      "at" to o.optLong("at").toDouble(),
    )
  }

  /** The phone's speech service before Celestial became the assistant (its package), if seen. */
  fun rememberSpeech(ctx: Context) {
    try {
      val now = Settings.Secure.getString(ctx.contentResolver, "voice_recognition_service") ?: return
      val pkg = ComponentName.unflattenFromString(now)?.packageName ?: return
      if (pkg != ctx.packageName) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(SPEECH, pkg).apply()
      }
    } catch (_: Exception) {
      // Not readable on this Android: the usual Google services are tried instead.
    }
  }

  fun speech(ctx: Context): String? {
    @Suppress("DEPRECATION")
    val found = ctx.packageManager
      .queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
      .mapNotNull { it.serviceInfo?.packageName }
      .filter { it != ctx.packageName }
      .distinct()
    val seen = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(SPEECH, null)
    return listOfNotNull(seen, "com.google.android.tts", "com.google.android.googlequicksearchbox", "com.google.android.as")
      .firstOrNull { it in found } ?: found.firstOrNull()
  }
}

class CelestialAssistModule : Module() {
  private val context: Context?
    get() = appContext.reactContext

  override fun definition() = ModuleDefinition {
    Name("CelestialAssist")
    Events("capture")

    OnCreate {
      context?.let { Capture.rememberSpeech(it) }
      Capture.onSaved = {
        try {
          sendEvent("capture", mapOf<String, Any?>())
        } catch (_: Exception) {
        }
      }
    }

    OnDestroy {
      Capture.onSaved = null
    }

    Function("take") {
      val ctx = context ?: return@Function null
      Capture.take(ctx)
    }

    Function("isAssistant") {
      val ctx = context ?: return@Function false
      try {
        VoiceInteractionService.isActiveService(ctx, ComponentName(ctx, AssistService::class.java))
      } catch (_: Exception) {
        false
      }
    }

    Function("speechService") {
      val ctx = context ?: return@Function null
      try {
        Capture.speech(ctx)
      } catch (_: Exception) {
        null
      }
    }

    AsyncFunction("goBack") {
      appContext.currentActivity?.moveTaskToBack(true) ?: false
    }.runOnQueue(Queues.MAIN)
  }
}
