package com.senkop.ytmremote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.facebook.react.ReactApplication
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import java.io.IOException
import java.net.URL
import java.util.concurrent.Executors

class DesktopVolumeKeysModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "DesktopVolumeKeys"

  @ReactMethod
  fun setEnabled(enabled: Boolean) {
    DesktopVolumeKeysModule.enabled = enabled
  }

  @ReactMethod
  fun updateMediaControls(
    title: String,
    artist: String,
    playing: Boolean,
    active: Boolean,
    positionSeconds: Double,
    durationSeconds: Double,
    artworkUrl: String,
  ) {
    val intent = Intent(reactApplicationContext, DesktopMediaControlsService::class.java)
      .setAction(DesktopMediaControlsService.ACTION_UPDATE)
      .putExtra(DesktopMediaControlsService.EXTRA_TITLE, title)
      .putExtra(DesktopMediaControlsService.EXTRA_ARTIST, artist)
      .putExtra(DesktopMediaControlsService.EXTRA_PLAYING, playing)
      .putExtra(DesktopMediaControlsService.EXTRA_ACTIVE, active)
      .putExtra(DesktopMediaControlsService.EXTRA_POSITION_SECONDS, positionSeconds)
      .putExtra(DesktopMediaControlsService.EXTRA_DURATION_SECONDS, durationSeconds)
      .putExtra(DesktopMediaControlsService.EXTRA_ARTWORK_URL, artworkUrl)
    if (active && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !DesktopMediaControlsService.isRunning) {
      reactApplicationContext.startForegroundService(intent)
    } else {
      reactApplicationContext.startService(intent)
    }
  }

  @ReactMethod
  fun clearMediaControls() {
    reactApplicationContext.stopService(
      Intent(reactApplicationContext, DesktopMediaControlsService::class.java)
    )
  }

  companion object {
    @Volatile
    var enabled = false
  }
}

class DesktopMediaControlsService : Service() {
  private var mediaSession: MediaSession? = null
  private var title = "YT Music"
  private var artist = "Phone Remote"
  private var playing = false
  private var active = false
  private var positionMs = 0L
  private var positionUpdatedAtMs = 0L
  private var durationMs = 0L
  private var artworkUrl: String? = null
  private var artworkBitmap: Bitmap? = null
  private val artworkExecutor = Executors.newSingleThreadExecutor()
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    isRunning = true
    createNotificationChannel()
    mediaSession = MediaSession(this, "YTMusicRemote").apply {
      setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS)
      setCallback(object : MediaSession.Callback() {
        override fun onPlay() = handleAction(ACTION_PLAY)
        override fun onPause() = handleAction(ACTION_PAUSE)
        override fun onSkipToNext() = emitAction(ACTION_NEXT)
        override fun onSkipToPrevious() = emitAction(ACTION_PREVIOUS)
      })
      isActive = true
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_UPDATE -> {
        title = intent.getStringExtra(EXTRA_TITLE) ?: title
        artist = intent.getStringExtra(EXTRA_ARTIST) ?: artist
        playing = intent.getBooleanExtra(EXTRA_PLAYING, playing)
        active = intent.getBooleanExtra(EXTRA_ACTIVE, true)
        durationMs = (intent.getDoubleExtra(EXTRA_DURATION_SECONDS, 0.0) * 1000)
          .toLong()
          .coerceAtLeast(0)
        positionMs = (intent.getDoubleExtra(EXTRA_POSITION_SECONDS, 0.0) * 1000)
          .toLong()
          .coerceIn(0, durationMs.takeIf { it > 0 } ?: Long.MAX_VALUE)
        positionUpdatedAtMs = SystemClock.elapsedRealtime()
        val nextArtworkUrl = intent.getStringExtra(EXTRA_ARTWORK_URL)
        if (nextArtworkUrl != artworkUrl) loadArtwork(nextArtworkUrl)
        if (!active) {
          stopForeground(STOP_FOREGROUND_REMOVE)
          mediaSession?.release()
          mediaSession = null
          artworkBitmap = null
          artworkUrl = null
          stopSelf()
          return START_NOT_STICKY
        }
        updatePlaybackState()
        showForegroundNotification()
      }
      ACTION_PLAY -> handleAction(ACTION_PLAY)
      ACTION_PAUSE -> handleAction(ACTION_PAUSE)
      ACTION_NEXT -> emitAction(ACTION_NEXT)
      ACTION_PREVIOUS -> emitAction(ACTION_PREVIOUS)
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    active = false
    artworkUrl = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    mediaSession?.release()
    mediaSession = null
    artworkExecutor.shutdownNow()
    isRunning = false
    super.onDestroy()
  }

  private fun handleAction(action: String) {
    playing = action == ACTION_PLAY
    updatePlaybackState()
    if (active) {
      showForegroundNotification()
    }
    emitAction(action)
  }

  private fun emitAction(action: String) {
    val reactContext = (application as? ReactApplication)?.reactHost?.currentReactContext ?: return
    reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(EVENT_MEDIA_CONTROL, when (action) {
        ACTION_PLAY -> "play"
        ACTION_PAUSE -> "pause"
        ACTION_NEXT -> "next"
        ACTION_PREVIOUS -> "previous"
        else -> return
      })
  }

  private fun updatePlaybackState() {
    val state = if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
    val now = SystemClock.elapsedRealtime()
    if (playing && positionUpdatedAtMs > 0) {
      positionMs = (positionMs + now - positionUpdatedAtMs)
        .coerceAtMost(durationMs.takeIf { it > 0 } ?: Long.MAX_VALUE)
    }
    positionUpdatedAtMs = now
    mediaSession?.setMetadata(
      MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, title)
        .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
        .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
        .putString(MediaMetadata.METADATA_KEY_ART_URI, artworkUrl)
        .apply {
          artworkBitmap?.let {
            putBitmap(MediaMetadata.METADATA_KEY_ART, it)
            putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it)
          }
        }
        .build()
    )
    mediaSession?.setPlaybackState(
      PlaybackState.Builder()
        .setActions(
          PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS
        )
        .setState(state, positionMs, if (playing) 1f else 0f, now)
        .build()
    )
  }

  private fun showForegroundNotification() {
    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun loadArtwork(url: String?) {
    artworkUrl = url?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
    artworkBitmap = null
    val requestedUrl = artworkUrl ?: return
    artworkExecutor.execute {
      val bitmap = try {
        URL(requestedUrl).openConnection().apply {
          connectTimeout = 5000
          readTimeout = 5000
        }.getInputStream().use { BitmapFactory.decodeStream(it) }
      } catch (error: IOException) {
        Log.w(TAG, "Unable to load playback artwork", error)
        null
      }
      mainHandler.post {
        if (active && artworkUrl == requestedUrl && bitmap != null) {
          artworkBitmap = bitmap
          updatePlaybackState()
          getSystemService(NotificationManager::class.java)
            .notify(NOTIFICATION_ID, buildNotification())
        }
      }
    }
  }

  private fun buildNotification(): Notification {
    val contentIntent = PendingIntent.getActivity(
      this,
      0,
      Intent(this, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      },
      pendingIntentFlags()
    )
    mediaSession?.setSessionActivity(contentIntent)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      Notification.Builder(this)
    }
    builder
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle(title)
      .setContentText(artist)
      .setContentIntent(contentIntent)
      .setCategory(Notification.CATEGORY_TRANSPORT)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .apply {
        artworkBitmap?.let { setLargeIcon(it) }
        if (durationMs > 0) {
          setProgress(
            durationMs.coerceAtMost(Int.MAX_VALUE.toLong()).toInt(),
            positionMs.coerceAtMost(Int.MAX_VALUE.toLong()).toInt(),
            false,
          )
        }
      }
      .addAction(action(android.R.drawable.ic_media_previous, "Previous", ACTION_PREVIOUS))
      .addAction(
        action(
          if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
          if (playing) "Pause" else "Play",
          if (playing) ACTION_PAUSE else ACTION_PLAY
        )
      )
      .addAction(action(android.R.drawable.ic_media_next, "Next", ACTION_NEXT))
      .setStyle(
        Notification.MediaStyle()
          .setMediaSession(mediaSession?.sessionToken)
          .setShowActionsInCompactView(0, 1, 2)
      )
    return builder.build()
  }

  private fun action(icon: Int, label: String, command: String): Notification.Action =
    Notification.Action.Builder(
      icon,
      label,
      PendingIntent.getService(
        this,
        command.hashCode(),
        Intent(this, DesktopMediaControlsService::class.java).setAction(command),
        pendingIntentFlags()
      )
    ).build()

  private fun pendingIntentFlags(): Int =
    PendingIntent.FLAG_UPDATE_CURRENT or
      (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Playback controls",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Controls for YT Music Desktop playback"
        setShowBadge(false)
      }
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
  }

  companion object {
    @Volatile
    var isRunning = false

    const val ACTION_UPDATE = "com.senkop.ytmremote.UPDATE"
    const val ACTION_PLAY = "com.senkop.ytmremote.PLAY"
    const val ACTION_PAUSE = "com.senkop.ytmremote.PAUSE"
    const val ACTION_NEXT = "com.senkop.ytmremote.NEXT"
    const val ACTION_PREVIOUS = "com.senkop.ytmremote.PREVIOUS"
    const val EXTRA_TITLE = "title"
    const val EXTRA_ARTIST = "artist"
    const val EXTRA_PLAYING = "playing"
    const val EXTRA_ACTIVE = "active"
    const val EXTRA_POSITION_SECONDS = "positionSeconds"
    const val EXTRA_DURATION_SECONDS = "durationSeconds"
    const val EXTRA_ARTWORK_URL = "artworkUrl"
    const val EVENT_MEDIA_CONTROL = "MediaControlAction"
    private const val TAG = "DesktopMediaControls"
    private const val CHANNEL_ID = "ytm-playback-controls"
    private const val NOTIFICATION_ID = 9863
  }
}

class DesktopVolumeKeysPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(DesktopVolumeKeysModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
