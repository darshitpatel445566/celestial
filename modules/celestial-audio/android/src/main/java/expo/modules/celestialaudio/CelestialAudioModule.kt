package expo.modules.celestialaudio

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.roundToInt

private class AudioException(message: String, cause: Throwable? = null) : CodedException("ERR_AUDIO", message, cause)

/**
 * Audio jobs for Make text: any recording the phone can play becomes 16 kHz mono 16-bit WAV, the
 * form Android's speech recognition reads from a file (expo-speech-recognition's audioSource).
 */
class CelestialAudioModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CelestialAudio")

    // Resolves { durationMs, bytes }.
    AsyncFunction("toSpeechWav") { input: String, output: String ->
      val context = appContext.reactContext ?: throw AudioException("Celestial isn't running")
      val outFile = File(if (output.startsWith("file://")) Uri.parse(output).path!! else output)
      try {
        convert(context, Uri.parse(input), outFile)
      } catch (e: AudioException) {
        outFile.delete()
        throw e
      } catch (e: Throwable) {
        outFile.delete()
        throw AudioException("${e.javaClass.simpleName}: ${e.message}", e)
      }
    }
  }
}

private const val OUT_RATE = 16000

/** Streams samples down to 16 kHz: a box filter against aliasing, then straight-line interpolation. */
private class Resampler(inRate: Int, private val emit: (Float) -> Unit) {
  private val step = inRate.toDouble() / OUT_RATE
  private val width = max(1, step.roundToInt())
  private val ring = FloatArray(width)
  private var ringAt = 0
  private var ringSum = 0.0
  private var filled = 0
  // Input samples seen, the last one (filtered), and where the next output sample falls.
  private var k = -1L
  private var last = 0f
  private var next = 0.0

  fun push(x: Float) {
    ringSum += x - ring[ringAt]
    ring[ringAt] = x
    ringAt = (ringAt + 1) % width
    if (filled < width) filled++
    val f = (ringSum / filled).toFloat()
    k++
    if (k == 0L) {
      last = f
    }
    // Output samples between the last input sample (k - 1) and this one (k).
    while (next <= k) {
      val t = (next - (k - 1)).toFloat().coerceIn(0f, 1f)
      emit(last + (f - last) * t)
      next += step
    }
    last = f
  }
}

private class WavWriter(file: File) {
  private val raf = RandomAccessFile(file, "rw")
  private val buf = ByteBuffer.allocate(64 * 1024).order(ByteOrder.LITTLE_ENDIAN)
  var samples = 0L
    private set

  init {
    raf.setLength(0)
    raf.write(ByteArray(44))
  }

  fun write(v: Float) {
    if (buf.remaining() < 2) flush()
    buf.putShort((v.coerceIn(-1f, 1f) * 32767f).roundToInt().toShort())
    samples++
  }

  private fun flush() {
    raf.write(buf.array(), 0, buf.position())
    buf.clear()
  }

  fun close() {
    flush()
    val data = samples * 2
    val h = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
    h.put("RIFF".toByteArray()).putInt((36 + data).toInt()).put("WAVE".toByteArray())
    h.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(OUT_RATE).putInt(OUT_RATE * 2).putShort(2).putShort(16)
    h.put("data".toByteArray()).putInt(data.toInt())
    raf.seek(0)
    raf.write(h.array())
    raf.close()
  }
}

private fun convert(context: Context, input: Uri, out: File): Map<String, Any> {
  val extractor = MediaExtractor()
  var codec: MediaCodec? = null
  try {
    if (input.scheme == null || input.scheme == "file") extractor.setDataSource(input.path ?: input.toString())
    else extractor.setDataSource(context, input, null)
    var track = -1
    for (i in 0 until extractor.trackCount) {
      if (extractor.getTrackFormat(i).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
        track = i
        break
      }
    }
    if (track < 0) throw AudioException("There is no sound in this file")
    extractor.selectTrack(track)
    val format = extractor.getTrackFormat(track)
    val mime = format.getString(MediaFormat.KEY_MIME)!!
    var rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    var encoding = AudioFormat.ENCODING_PCM_16BIT

    out.parentFile?.mkdirs()
    val wav = WavWriter(out)
    var resampler: Resampler? = null
    val dec = MediaCodec.createDecoderByType(mime)
    codec = dec
    dec.configure(format, null, null, 0)
    dec.start()
    val info = MediaCodec.BufferInfo()
    var inputDone = false
    var idle = 0
    while (true) {
      if (!inputDone) {
        val i = dec.dequeueInputBuffer(10_000)
        if (i >= 0) {
          val b = dec.getInputBuffer(i)!!
          val n = extractor.readSampleData(b, 0)
          if (n < 0) {
            dec.queueInputBuffer(i, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            inputDone = true
          } else {
            dec.queueInputBuffer(i, 0, n, extractor.sampleTime, 0)
            extractor.advance()
          }
        }
      }
      val o = dec.dequeueOutputBuffer(info, 10_000)
      if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        val f = dec.outputFormat
        rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        if (Build.VERSION.SDK_INT >= 24 && f.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
          encoding = f.getInteger(MediaFormat.KEY_PCM_ENCODING)
        }
        resampler = null
      } else if (o >= 0) {
        idle = 0
        val b = dec.getOutputBuffer(o)
        if (b != null && info.size > 0) {
          b.position(info.offset)
          b.limit(info.offset + info.size)
          val r = resampler ?: Resampler(rate) { wav.write(it) }.also { resampler = it }
          val ch = max(1, channels)
          if (encoding == AudioFormat.ENCODING_PCM_FLOAT) {
            val fb = b.order(ByteOrder.nativeOrder()).asFloatBuffer()
            while (fb.remaining() >= ch) {
              var sum = 0f
              for (c in 0 until ch) sum += fb.get()
              r.push(sum / ch)
            }
          } else {
            val sb = b.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            while (sb.remaining() >= ch) {
              var sum = 0f
              for (c in 0 until ch) sum += sb.get() / 32768f
              r.push(sum / ch)
            }
          }
        }
        dec.releaseOutputBuffer(o, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      } else if (inputDone && ++idle > 500) {
        // Five seconds without output after the end: take what came.
        break
      }
    }
    wav.close()
    if (wav.samples == 0L) throw AudioException("There is no sound in this file")
    return mapOf("durationMs" to (wav.samples * 1000.0 / OUT_RATE), "bytes" to (44.0 + wav.samples * 2))
  } finally {
    try {
      codec?.stop()
    } catch (ignored: Throwable) {
    }
    codec?.release()
    extractor.release()
  }
}
