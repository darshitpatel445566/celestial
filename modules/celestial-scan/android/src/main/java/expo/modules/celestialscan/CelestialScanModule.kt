package expo.modules.celestialscan

import android.app.Activity
import android.content.Context
import android.net.Uri
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

private const val SCAN_REQUEST = 4417

/**
 * Scans paper with Google's document scanner (from Google Play services): it finds the page's
 * edges, straightens and cleans it, and can take several pages. The pages come back as JPEG files
 * and one PDF, copied into Celestial's own cache so JavaScript can keep or move them.
 */
class CelestialScanModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("CelestialScan")

    // Resolves { pages, pdf, pageCount }, or null when the person backs out.
    AsyncFunction("scan") { pageLimit: Int, fromGallery: Boolean, promise: Promise ->
      if (pending != null) {
        promise.reject("ERR_SCAN_BUSY", "The scanner is already open", null)
        return@AsyncFunction
      }
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_SCAN_NO_SCREEN", "Celestial isn't on screen", null)
        return@AsyncFunction
      }
      val options = GmsDocumentScannerOptions.Builder()
        .setGalleryImportAllowed(fromGallery)
        .setPageLimit(pageLimit.coerceIn(1, 50))
        .setResultFormats(
          GmsDocumentScannerOptions.RESULT_FORMAT_JPEG,
          GmsDocumentScannerOptions.RESULT_FORMAT_PDF
        )
        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
        .build()
      pending = promise
      GmsDocumentScanning.getClient(options)
        .getStartScanIntent(activity)
        .addOnSuccessListener { sender ->
          try {
            activity.startIntentSenderForResult(sender, SCAN_REQUEST, null, 0, 0, 0)
          } catch (e: Exception) {
            pending = null
            promise.reject("ERR_SCAN_START", e.message ?: "The scanner didn't open", e)
          }
        }
        .addOnFailureListener { e ->
          pending = null
          promise.reject("ERR_SCAN_UNAVAILABLE", e.message ?: "The scanner isn't available on this phone", e)
        }
      Unit
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != SCAN_REQUEST) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      if (payload.resultCode != Activity.RESULT_OK) {
        promise.resolve()
        return@OnActivityResult
      }
      val result = GmsDocumentScanningResult.fromActivityResultIntent(payload.data)
      if (result == null) {
        promise.resolve()
        return@OnActivityResult
      }
      try {
        val dir = File(context.cacheDir, "scans/${System.currentTimeMillis()}")
        dir.mkdirs()
        val pages = result.pages.orEmpty().mapIndexed { i, page ->
          saveCopy(page.imageUri, File(dir, "page-${i + 1}.jpg"))
        }
        val pdf = result.pdf
        val pdfPath = if (pdf != null) saveCopy(pdf.uri, File(dir, "scan.pdf")) else null
        val pageCount = pdf?.pageCount ?: pages.size
        promise.resolve(mapOf("pages" to pages, "pdf" to pdfPath, "pageCount" to pageCount))
      } catch (e: Exception) {
        promise.reject("ERR_SCAN_SAVE", e.message ?: "The scan couldn't be saved", e)
      }
    }
  }

  /** Copies a scanner file into our cache and returns its file:// address. */
  private fun saveCopy(from: Uri, to: File): String {
    val input = context.contentResolver.openInputStream(from)
      ?: throw IllegalStateException("Couldn't read the scan")
    input.use { source -> to.outputStream().use { target -> source.copyTo(target) } }
    return Uri.fromFile(to).toString()
  }
}
