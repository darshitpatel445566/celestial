package expo.modules.celestialassist

import android.app.assist.AssistContent
import android.app.assist.AssistStructure
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.service.voice.VoiceInteractionSession
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * One hold of the power button: Android hands over what the app on screen shares with an assistant
 * (its link, when it gives one) and a picture of the screen (when those are on in the assistant
 * settings). They are kept for the app (Capture), then Celestial comes forward. Nothing is shown here.
 */
internal class AssistSession(context: Context) : VoiceInteractionSession(context) {
  private val main = Handler(Looper.getMainLooper())
  private var wantAssist = false
  private var wantShot = false
  private var sent = false
  private var url: String? = null
  private var pkg: String? = null
  private var shot: File? = null
  private var shotW = 0
  private var shotH = 0
  private val giveUp = Runnable { send() }

  override fun onShow(args: Bundle?, showFlags: Int) {
    super.onShow(args, showFlags)
    sent = false
    url = null
    pkg = null
    shot = null
    wantAssist = showFlags and VoiceInteractionSession.SHOW_WITH_ASSIST != 0
    wantShot = showFlags and VoiceInteractionSession.SHOW_WITH_SCREENSHOT != 0
    if (!wantAssist && !wantShot) send() else main.postDelayed(giveUp, 1500)
  }

  // Android 10+: once per activity on screen; the first is the one in front.
  override fun onHandleAssist(state: VoiceInteractionSession.AssistState) {
    if (state.index == 0) read(state.assistStructure, state.assistContent)
    if (state.index >= state.count - 1) {
      wantAssist = false
      maybeSend()
    }
  }

  @Deprecated("Before Android 10")
  override fun onHandleAssist(data: Bundle?, structure: AssistStructure?, content: AssistContent?) {
    read(structure, content)
    wantAssist = false
    maybeSend()
  }

  override fun onHandleScreenshot(screenshot: Bitmap?) {
    try {
      if (screenshot != null) keepShot(screenshot)
    } catch (_: Exception) {
    }
    wantShot = false
    maybeSend()
  }

  private fun read(structure: AssistStructure?, content: AssistContent?) {
    try {
      pkg = structure?.activityComponent?.packageName ?: pkg
      url = linkFrom(content) ?: url
    } catch (_: Exception) {
    }
  }

  private fun maybeSend() {
    if (!wantAssist && !wantShot) send()
  }

  private fun send() {
    if (sent) return
    sent = true
    main.removeCallbacks(giveUp)
    val o = JSONObject()
    url?.let { o.put("url", it) }
    pkg?.let { p ->
      o.put("pkg", p)
      appName(p)?.let { o.put("app", it) }
    }
    shot?.let {
      o.put("shot", Uri.fromFile(it).toString())
      o.put("width", shotW)
      o.put("height", shotH)
    }
    o.put("at", System.currentTimeMillis())
    Capture.save(context, o)
    val open = Intent(context, CaptureActivity::class.java)
    try {
      if (Build.VERSION.SDK_INT >= 29) startAssistantActivity(open)
      else context.startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: Exception) {
      try {
        context.startActivity(Intent(context, CaptureActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      } catch (_: Exception) {
      }
    }
    finish()
  }

  /** The page's or video's address, from what the app shares with an assistant. */
  private fun linkFrom(c: AssistContent?): String? {
    if (c == null) return null
    c.webUri?.toString()?.let { if (isWeb(it)) return it }
    c.intent?.data?.toString()?.let { if (isWeb(it)) return it }
    c.clipData?.let { clip ->
      for (i in 0 until clip.itemCount) {
        val item = clip.getItemAt(i)
        item.uri?.toString()?.let { if (isWeb(it)) return it }
        item.text?.toString()?.let { t -> LINK.find(t)?.value?.let { return it } }
      }
    }
    c.structuredData?.let { s ->
      try {
        val j = JSONObject(s)
        for (k in listOf("url", "@id")) j.optString(k).let { if (isWeb(it)) return it }
      } catch (_: Exception) {
      }
    }
    return null
  }

  private fun isWeb(s: String) = s.startsWith("https://") || s.startsWith("http://")

  private fun appName(p: String): String? =
    try {
      val pm = context.packageManager
      pm.getApplicationLabel(pm.getApplicationInfo(p, 0)).toString()
    } catch (_: Exception) {
      null
    }

  /** The screen, as a JPEG in the cache (the last capture's goes). */
  private fun keepShot(b: Bitmap) {
    val dir = File(context.cacheDir, "capture").apply { mkdirs() }
    dir.listFiles()?.forEach { it.delete() }
    val bmp = if (Build.VERSION.SDK_INT >= 26 && b.config == Bitmap.Config.HARDWARE) b.copy(Bitmap.Config.ARGB_8888, false) else b
    val f = File(dir, "shot-${System.currentTimeMillis()}.jpg")
    FileOutputStream(f).use { bmp.compress(Bitmap.CompressFormat.JPEG, 85, it) }
    shot = f
    shotW = bmp.width
    shotH = bmp.height
  }

  private companion object {
    val LINK = Regex("""https?://[^\s"'<>]+""")
  }
}
