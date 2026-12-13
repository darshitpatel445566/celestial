package expo.modules.celestialocr

import android.graphics.Rect
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads the words in a picture (a scanned page, a photo of a bill) with Google's text recognition,
 * on the phone. Two readers: Latin letters (English) and Devanagari (Hindi). Each line and word
 * comes with its box in the picture, so a scan's words can be searched and highlighted.
 */
class CelestialOcrModule : Module() {
  private var latin: TextRecognizer? = null
  private var devanagari: TextRecognizer? = null

  private fun reader(script: String): TextRecognizer =
    if (script == "devanagari") {
      devanagari ?: TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build()).also { devanagari = it }
    } else {
      latin ?: TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).also { latin = it }
    }

  override fun definition() = ModuleDefinition {
    Name("CelestialOcr")

    // Resolves { width, height, rotation, text, lines: [{ t, b: [l, t, r, b], w: [{ t, b }] }] }.
    // Rejects with ERR_OCR_UNAVAILABLE while Google Play services is still fetching the reader.
    AsyncFunction("read") { uri: String, script: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("ERR_OCR", "Celestial isn't running", null)
        return@AsyncFunction
      }
      try {
        val image = InputImage.fromFilePath(context, Uri.parse(uri))
        reader(script).process(image)
          .addOnSuccessListener { text ->
            promise.resolve(toMap(text, image.width, image.height, image.rotationDegrees))
          }
          .addOnFailureListener { e ->
            val waiting = (e.message ?: "").contains("download", ignoreCase = true) ||
              (e.message ?: "").contains("unavailable", ignoreCase = true)
            promise.reject(
              if (waiting) "ERR_OCR_UNAVAILABLE" else "ERR_OCR",
              "${e.javaClass.simpleName}: ${e.message}",
              e
            )
          }
      } catch (e: Throwable) {
        promise.reject("ERR_OCR", "${e.javaClass.simpleName}: ${e.message}", e)
      }
      Unit
    }

    OnDestroy {
      try {
        latin?.close()
        devanagari?.close()
      } catch (_: Throwable) {
      }
      latin = null
      devanagari = null
    }
  }

  private fun box(r: Rect?): List<Int> = if (r == null) listOf(0, 0, 0, 0) else listOf(r.left, r.top, r.right, r.bottom)

  private fun toMap(text: Text, width: Int, height: Int, rotation: Int): Map<String, Any?> {
    val lines = mutableListOf<Map<String, Any?>>()
    for (block in text.textBlocks) {
      for (line in block.lines) {
        val words = line.elements.map { el -> mapOf("t" to el.text, "b" to box(el.boundingBox)) }
        lines.add(mapOf("t" to line.text, "b" to box(line.boundingBox), "w" to words))
      }
    }
    return mapOf("width" to width, "height" to height, "rotation" to rotation, "text" to text.text, "lines" to lines)
  }
}
