package expo.modules.celestialshare

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Parcelable
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

/** Files bigger than this are left out (Celestial keeps notes, not films). */
private const val MAX_BYTES = 300L * 1024 * 1024

/**
 * What other apps send to Celestial: Share (SEND, SEND_MULTIPLE) and Open with (VIEW) for PDFs,
 * photos, audio, and text or links. Files are copied into the app's cache straight away (the
 * sending app's permission to read them ends soon), then handed to JS: on start with take(),
 * while running with the "shared" event. Only content:// addresses are read (never file://, which
 * could point at Celestial's own private files).
 */
class CelestialShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CelestialShare")
    Events("shared")

    // What the app was opened with: read once, then the activity forgets it (so an update that
    // starts the app's JS again doesn't add it a second time).
    AsyncFunction("take") {
      val activity = appContext.currentActivity ?: return@AsyncFunction null
      val intent = activity.intent ?: return@AsyncFunction null
      val out = read(intent)
      if (out != null) activity.intent = Intent(Intent.ACTION_MAIN)
      out
    }

    // Shared while Celestial is open: copied off the main thread (files can be big), then sent.
    OnNewIntent { intent ->
      val action = intent.action
      if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE && action != Intent.ACTION_VIEW) {
        return@OnNewIntent
      }
      Thread {
        val out = read(intent)
        if (out != null) sendEvent("shared", out)
      }.start()
    }
  }

  private fun read(intent: Intent): Map<String, Any?>? {
    val context = appContext.reactContext ?: return null
    val type = intent.type
    return when (intent.action) {
      Intent.ACTION_SEND -> {
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
        val stream = parcelable<Uri>(intent, Intent.EXTRA_STREAM)
        val files = listOfNotNull(stream).map { copy(context, it, type) }
        result(files, text, subject)
      }
      Intent.ACTION_SEND_MULTIPLE -> {
        val streams = parcelables<Uri>(intent, Intent.EXTRA_STREAM)
        val files = streams.map { copy(context, it, type) }
        result(files, intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(), intent.getStringExtra(Intent.EXTRA_SUBJECT))
      }
      Intent.ACTION_VIEW -> {
        val uri = intent.data ?: return null
        if (uri.scheme != "content") return null
        result(listOf(copy(context, uri, type)), null, null)
      }
      else -> null
    }
  }

  private fun result(files: List<Map<String, Any?>?>, text: String?, subject: String?): Map<String, Any?>? {
    val kept = files.filterNotNull()
    if (kept.isEmpty() && text.isNullOrBlank()) {
      return if (files.isEmpty()) null else mapOf("files" to kept, "text" to null, "subject" to null, "skipped" to files.size)
    }
    return mapOf("files" to kept, "text" to text, "subject" to subject, "skipped" to files.size - kept.size)
  }

  @Suppress("DEPRECATION")
  private fun <T : Parcelable> parcelable(intent: Intent, key: String): T? = try {
    intent.getParcelableExtra(key)
  } catch (ignored: Throwable) {
    null
  }

  @Suppress("DEPRECATION")
  private fun <T : Parcelable> parcelables(intent: Intent, key: String): List<T> = try {
    intent.getParcelableArrayListExtra<T>(key) ?: emptyList()
  } catch (ignored: Throwable) {
    emptyList()
  }

  private fun copy(context: Context, uri: Uri, intentType: String?): Map<String, Any?>? {
    if (uri.scheme != "content") return null
    return try {
      val resolver = context.contentResolver
      var name: String? = null
      var size: Long? = null
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          if (!c.isNull(0)) name = c.getString(0)
          if (!c.isNull(1)) size = c.getLong(1)
        }
      }
      if ((size ?: 0L) > MAX_BYTES) return null
      val fromName = name?.substringAfterLast('.', "")?.lowercase()?.takeIf { it.length in 1..5 }
      val mime = resolver.getType(uri)?.takeIf { it.isNotBlank() && !it.contains('*') }
        ?: fromName?.let { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }
        ?: intentType?.takeIf { !it.contains('*') }
        ?: "application/octet-stream"
      val ext = fromName ?: MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "bin"
      val dir = File(context.cacheDir, "shared").apply { mkdirs() }
      val out = File(dir, "${UUID.randomUUID()}.$ext")
      val input = resolver.openInputStream(uri) ?: return null
      input.use { i -> out.outputStream().use { o -> i.copyTo(o) } }
      if (out.length() > MAX_BYTES) {
        out.delete()
        return null
      }
      val info = mutableMapOf<String, Any?>(
        "uri" to Uri.fromFile(out).toString(),
        "name" to (name ?: out.name),
        "mime" to mime,
        "size" to out.length().toDouble(),
      )
      if (mime.startsWith("image/")) info.putAll(imageSize(out))
      if (mime.startsWith("audio/") || mime == "application/ogg") info["durationMs"] = duration(out)
      info
    } catch (e: Throwable) {
      Log.w("CelestialShare", "Couldn't copy what was shared: ${e.message}")
      null
    }
  }

  /** The picture's size as it is shown (turned upright, as its camera noted). */
  private fun imageSize(file: File): Map<String, Any?> {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, o)
    var w = o.outWidth
    var h = o.outHeight
    try {
      val turn = ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
      if (turn == ExifInterface.ORIENTATION_ROTATE_90 || turn == ExifInterface.ORIENTATION_ROTATE_270 ||
        turn == ExifInterface.ORIENTATION_TRANSPOSE || turn == ExifInterface.ORIENTATION_TRANSVERSE
      ) {
        val t = w
        w = h
        h = t
      }
    } catch (ignored: Throwable) {
    }
    return mapOf("width" to (if (w > 0) w.toDouble() else null), "height" to (if (h > 0) h.toDouble() else null))
  }

  private fun duration(file: File): Double? {
    val r = MediaMetadataRetriever()
    return try {
      r.setDataSource(file.path)
      r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull()
    } catch (ignored: Throwable) {
      null
    } finally {
      try {
        if (Build.VERSION.SDK_INT >= 29) r.close() else r.release()
      } catch (ignored: Throwable) {
      }
    }
  }
}
