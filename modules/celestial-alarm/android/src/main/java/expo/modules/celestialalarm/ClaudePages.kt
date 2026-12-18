package expo.modules.celestialalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Pages Claude pushes through the Celestial connector. The app fetches and keeps them while it is
 * open; this checks in the background (a job about every 15 minutes, only when online, kept across
 * restarts) and posts "New from Claude: <title>", so a page is known about even with the app
 * closed. Tapping the notification opens the Claude tab, where the app fetches the page.
 */
internal object ClaudePages {
  private const val JOB_ID = 6101
  private const val NOTIF_ID = 4201
  private const val REQ_OPEN = 5201
  const val CH_CLAUDE = "celestial_claude_v1"

  private const val URL_KEY = "claude_url"
  private const val KEY_KEY = "claude_key"
  /** The newest page the app already has (ms) */
  private const val SEEN_KEY = "claude_seen"
  /** The newest page a notification was posted for (ms) */
  private const val TOLD_KEY = "claude_told"

  /** Where the connector is and its key; both set: the background check runs, else it stops. */
  fun setConnection(ctx: Context, url: String, key: String) {
    Store.prefs(ctx).edit().putString(URL_KEY, url.trim()).putString(KEY_KEY, key.trim()).commit()
    if (url.isBlank() || key.isBlank()) cancel(ctx) else schedule(ctx)
  }

  fun connection(ctx: Context): JSONObject {
    val p = Store.prefs(ctx)
    return JSONObject()
      .put("url", p.getString(URL_KEY, "") ?: "")
      .put("key", p.getString(KEY_KEY, "") ?: "")
      .put("seen", p.getLong(SEEN_KEY, 0L).toDouble())
  }

  /** The app has the pages up to this time: no notification for them, and its own one goes. */
  fun setSeen(ctx: Context, ms: Long) {
    val p = Store.prefs(ctx)
    if (ms > p.getLong(SEEN_KEY, 0L)) p.edit().putLong(SEEN_KEY, ms).commit()
    if (ms >= p.getLong(TOLD_KEY, 0L)) Notifs.manager(ctx).cancel(NOTIF_ID)
  }

  private fun scheduler(ctx: Context) = ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler

  private fun schedule(ctx: Context) {
    val js = scheduler(ctx)
    if (Build.VERSION.SDK_INT >= 24 && js.getPendingJob(JOB_ID) != null) return
    val job = JobInfo.Builder(JOB_ID, ComponentName(ctx, ClaudeCheckJob::class.java))
      .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
      .setPeriodic(15 * 60 * 1000L)
      .setPersisted(true)
      .build()
    js.schedule(job)
  }

  private fun cancel(ctx: Context) = scheduler(ctx).cancel(JOB_ID)

  /** One check (a background thread). False: try again later (no network, server trouble). */
  fun check(ctx: Context): Boolean {
    val p = Store.prefs(ctx)
    val base = p.getString(URL_KEY, "") ?: ""
    val key = p.getString(KEY_KEY, "") ?: ""
    if (base.isBlank() || key.isBlank()) return true
    val after = maxOf(p.getLong(SEEN_KEY, 0L), p.getLong(TOLD_KEY, 0L))
    val conn = URL(base.trimEnd('/') + "/latest?after=" + after).openConnection() as HttpURLConnection
    try {
      conn.connectTimeout = 15000
      conn.readTimeout = 20000
      conn.setRequestProperty("Authorization", "Bearer $key")
      val code = conn.responseCode
      // A wrong key won't get better by trying again soon; the app shows it in Settings.
      if (code != 200) return code in 400..499
      val o = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
      val count = o.optInt("count", 0)
      if (count <= 0) return true
      notify(ctx, o.optString("title", "A new page"), count)
      p.edit().putLong(TOLD_KEY, o.optLong("createdAt", System.currentTimeMillis())).commit()
      return true
    } catch (e: Exception) {
      return false
    } finally {
      conn.disconnect()
    }
  }

  private fun notify(ctx: Context, title: String, count: Int) {
    val nm = Notifs.manager(ctx)
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH_CLAUDE) == null) {
      val ch = NotificationChannel(CH_CLAUDE, "Pages from Claude", NotificationManager.IMPORTANCE_DEFAULT)
      ch.description = "A page Claude pushed to your Claude tab"
      nm.createNotificationChannel(ch)
    }
    val open = PendingIntent.getActivity(ctx, REQ_OPEN, Intents.deepLink(ctx, "celestial://claude", false), Intents.FLAGS)
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CH_CLAUDE) else Notification.Builder(ctx)
    b.setSmallIcon(R.drawable.celestial_notification)
    b.setColor(C.YELLOW)
    b.setContentTitle(if (count > 1) "$count new pages from Claude" else "New from Claude")
    b.setContentText(title)
    b.setContentIntent(open)
    b.setAutoCancel(true)
    nm.notify(NOTIF_ID, b.build())
  }
}

/** The background check, run by Android's job scheduler. */
class ClaudeCheckJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      val ok = try {
        ClaudePages.check(applicationContext)
      } catch (e: Exception) {
        false
      }
      jobFinished(params, !ok)
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}
