package expo.modules.celestialassist

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer

/** Celestial as the digital assistant app (Settings → Default apps → Digital assistant app). */
class AssistService : VoiceInteractionService()

/** Each hold of the power button: one session (AssistSession). */
class AssistSessionService : VoiceInteractionSessionService() {
  override fun onNewSession(args: Bundle?): VoiceInteractionSession = AssistSession(this)
}

/**
 * Android wants a speech service from every assistant app and makes it the phone's default. This
 * one recognizes nothing (it says so at once); Celestial's own dictation names the real one.
 */
class AssistRecognition : RecognitionService() {
  override fun onStartListening(recognizerIntent: Intent?, listener: RecognitionService.Callback) {
    try {
      listener.error(SpeechRecognizer.ERROR_CLIENT)
    } catch (_: Exception) {
    }
  }

  override fun onCancel(listener: RecognitionService.Callback) {}

  override fun onStopListening(listener: RecognitionService.Callback) {}
}

/**
 * Started by the session as the assistant's activity (allowed from the assistant); it brings
 * Celestial's own screen forward, where the quick note card opens with the capture, and goes.
 */
class CaptureActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
      try {
        startActivity(it)
      } catch (_: Exception) {
      }
    }
    finish()
    @Suppress("DEPRECATION")
    overridePendingTransition(0, 0)
  }
}
