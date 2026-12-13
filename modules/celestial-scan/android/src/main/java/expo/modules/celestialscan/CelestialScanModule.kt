package expo.modules.celestialscan

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult.Companion.ACTION_INTENT_SENDER_REQUEST
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult.Companion.EXTRA_INTENT_SENDER_REQUEST
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import expo.modules.kotlin.Promise
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.Serializable

class ScanInput : Serializable

class ScanOutcome(val finished: Boolean, val result: GmsDocumentScanningResult?)

/**
 * Opens Google's scanner screen through the app's activity-result registry, the same way Expo's
 * own camera module does (an IntentSender wrapped in an IntentSenderRequest).
 */
class ScanContract(private val sender: () -> IntentSender?) : AppContextActivityResultContract<ScanInput, ScanOutcome> {
  override fun createIntent(context: Context, input: ScanInput): Intent {
    val ready = sender() ?: throw IllegalStateException("The scanner wasn't ready to open")
    val request = IntentSenderRequest.Builder(ready).build()
    return Intent(ACTION_INTENT_SENDER_REQUEST).putExtra(EXTRA_INTENT_SENDER_REQUEST, request)
  }

  override fun parseResult(input: ScanInput, resultCode: Int, intent: Intent?): ScanOutcome {
    if (resultCode != Activity.RESULT_OK) return ScanOutcome(false, null)
    return ScanOutcome(true, GmsDocumentScanningResult.fromActivityResultIntent(intent))
  }
}

/**
 * Scans paper with Google's document scanner (from Google Play services): it finds the page's
 * edges, straightens and cleans it, takes several pages (or picks them from photos), and lets the
 * person reorder, delete, crop, rotate and filter them. The pages come back as JPEG files and one
 * PDF, copied into Celestial's own cache so JavaScript can keep or move them.
 */
class CelestialScanModule : Module() {
  private var sender: IntentSender? = null
  private var pending: Promise? = null
  private lateinit var launcher: AppContextActivityResultLauncher<ScanInput, ScanOutcome>

  override fun definition() = ModuleDefinition {
    Name("CelestialScan")

    RegisterActivityContracts {
      launcher = registerForActivityResult(ScanContract { sender }) { _, _ ->
        // Android rebuilt Celestial's screen while the scanner was open: that scan is lost.
        sender = null
        pending?.reject("ERR_SCAN_LOST", "Celestial restarted while the scanner was open. Please scan again.", null)
        pending = null
      }
    }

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
      pending = promise
      try {
        val options = GmsDocumentScannerOptions.Builder()
          .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
          .setGalleryImportAllowed(fromGallery)
          .setPageLimit(pageLimit.coerceIn(1, 50))
          .setResultFormats(
            GmsDocumentScannerOptions.RESULT_FORMAT_JPEG,
            GmsDocumentScannerOptions.RESULT_FORMAT_PDF
          )
          .build()
        GmsDocumentScanning.getClient(options)
          .getStartScanIntent(activity)
          .addOnSuccessListener { intentSender ->
            try {
              sender = intentSender
              launcher.launch(ScanInput()) { outcome -> finish(outcome) }
            } catch (e: Throwable) {
              fail("ERR_SCAN_START", "The scanner didn't open", e)
            }
          }
          .addOnFailureListener { e ->
            fail("ERR_SCAN_UNAVAILABLE", "The scanner isn't available on this phone", e)
          }
      } catch (e: Throwable) {
        fail("ERR_SCAN_START", "The scanner didn't open", e)
      }
      Unit
    }
  }

  /** Rejects with what went wrong in full (the kind of error, its message and where), for the problem log. */
  private fun fail(code: String, what: String, e: Throwable) {
    sender = null
    val promise = pending ?: return
    pending = null
    val where = e.stackTrace.take(6).joinToString(" ← ") { "${it.className.substringAfterLast('.')}.${it.methodName}:${it.lineNumber}" }
    promise.reject(code, "$what: ${e.javaClass.simpleName}${e.message?.let { " ($it)" } ?: ""} at $where", e)
  }

  private fun finish(outcome: ScanOutcome) {
    sender = null
    val promise = pending ?: return
    val result = outcome.result
    if (!outcome.finished || result == null) {
      pending = null
      promise.resolve(null)
      return
    }
    val context = appContext.reactContext
    if (context == null) {
      fail("ERR_SCAN_SAVE", "The scan couldn't be saved", IllegalStateException("Celestial was closed"))
      return
    }
    // Copying a few photos takes a moment: not on the screen's thread.
    Thread {
      try {
        val dir = File(context.cacheDir, "scans/${System.currentTimeMillis()}")
        dir.mkdirs()
        val pages = result.pages.orEmpty().mapIndexed { i, page ->
          saveCopy(context, page.imageUri, File(dir, "page-${i + 1}.jpg"))
        }
        val pdf = result.pdf
        val pdfPath = if (pdf != null) saveCopy(context, pdf.uri, File(dir, "scan.pdf")) else null
        val pageCount = pdf?.pageCount ?: pages.size
        pending = null
        promise.resolve(mapOf("pages" to pages, "pdf" to pdfPath, "pageCount" to pageCount))
      } catch (e: Throwable) {
        fail("ERR_SCAN_SAVE", "The scan couldn't be saved", e)
      }
    }.start()
  }

  /** Copies a scanner file into our cache and returns its file:// address. */
  private fun saveCopy(context: Context, from: Uri, to: File): String {
    val input = context.contentResolver.openInputStream(from)
      ?: throw IllegalStateException("Couldn't read the scan")
    input.use { source -> to.outputStream().use { target -> source.copyTo(target) } }
    return Uri.fromFile(to).toString()
  }
}
