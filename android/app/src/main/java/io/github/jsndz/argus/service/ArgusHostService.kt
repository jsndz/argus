package io.github.jsndz.argus.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import io.github.jsndz.argus.MainActivity
import io.github.jsndz.argus.R
import io.github.jsndz.argus.media.HlsBroadcastEngine
import io.github.jsndz.argus.media.MediaStoreManager
import io.github.jsndz.argus.media.SegmenterBridge
import io.github.jsndz.argus.network.NetworkDiscovery
import io.github.jsndz.argus.server.ArgusHttpServer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

data class HostRuntimeState(
    val isHosting: Boolean = false,
    val port: Int = 5000,
    val activeIp: String = "127.0.0.1",
    val broadcastingFileId: String? = null,
    val error: String? = null
) {
    val watchUrl: String get() = "http://$activeIp:$port/watch"
}

class ArgusHostService : Service() {
    companion object {
        const val ACTION_START = "io.github.jsndz.argus.START"
        const val ACTION_STOP = "io.github.jsndz.argus.STOP"
        const val ACTION_BROADCAST_START = "io.github.jsndz.argus.BROADCAST_START"
        const val ACTION_BROADCAST_STOP = "io.github.jsndz.argus.BROADCAST_STOP"
        const val EXTRA_FILE_ID = "file_id"
        private const val CHANNEL_ID = "argus_hosting_channel"
        private const val NOTIF_ID = 1001

        private val _state = MutableStateFlow(HostRuntimeState())
        val state: StateFlow<HostRuntimeState> = _state.asStateFlow()

        fun startHosting(context: Context) {
            val intent = Intent(context, ArgusHostService::class.java).apply { action = ACTION_START }
            context.startForegroundService(intent)
        }

        fun stopHosting(context: Context) {
            val intent = Intent(context, ArgusHostService::class.java).apply { action = ACTION_STOP }
            context.startService(intent)
        }
    }

    private var server: ArgusHttpServer? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private lateinit var mediaStore: MediaStoreManager
    private val broadcastEngine = HlsBroadcastEngine()

    override fun onCreate() {
        super.onCreate()
        mediaStore = MediaStoreManager(applicationContext)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopAll()
                stopSelf()
            }
            ACTION_BROADCAST_START -> {
                val fileId = intent.getStringExtra(EXTRA_FILE_ID)
                val item = fileId?.let { mediaStore.getById(it) }
                if (item != null) {
                    val hlsDir = mediaStore.getHlsDir(item.id)
                    Thread {
                        val existing = hlsDir.listFiles { f -> f.name.endsWith(".ts") }
                        if (existing == null || existing.isEmpty()) {
                            SegmenterBridge.segmentToHls(File(item.path), hlsDir)
                        }
                        val hasSegments = broadcastEngine.startBroadcast(item, hlsDir)
                        _state.value = _state.value.copy(
                            broadcastingFileId = if (hasSegments) item.id else null,
                            error = if (hasSegments) null else (
                                SegmenterBridge.getLoadError()
                                    ?: "Failed to segment MP4 for Live HLS. On-Demand VOD on /watch is ready!"
                            )
                        )
                    }.start()
                } else {
                    _state.value = _state.value.copy(error = "Selected video not found in library.")
                }
            }
            ACTION_BROADCAST_STOP -> {
                broadcastEngine.stopBroadcast()
                _state.value = _state.value.copy(broadcastingFileId = null)
            }
            else -> startServer()
        }
        return START_NOT_STICKY
    }

    private fun startServer() {
        if (server != null) return
        val ip = NetworkDiscovery.getActiveLanIp()
        val notif = buildNotification("Hosting at http://$ip:5000/watch")
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            } else {
                startForeground(NOTIF_ID, notif)
            }
        } catch (e: SecurityException) {
            _state.value = HostRuntimeState(
                isHosting = false,
                error = "Permission required for foreground hosting: ${e.message}"
            )
            stopSelf()
            return
        }

        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Argus::HostWakeLock").apply {
            acquire(12 * 60 * 60 * 1000L)
        }

        try {
            val srv = ArgusHttpServer(
                context = applicationContext,
                port = 5000,
                mediaStore = mediaStore,
                broadcastEngine = broadcastEngine,
                getActiveIp = { NetworkDiscovery.getActiveLanIp() }
            )
            srv.start()
            server = srv
            _state.value = HostRuntimeState(
                isHosting = true,
                port = srv.listeningPort,
                activeIp = ip,
                error = null
            )
        } catch (e: Exception) {
            _state.value = HostRuntimeState(
                isHosting = false,
                error = "Port 5000 unavailable: ${e.message}"
            )
            stopAll()
            stopSelf()
        }
    }

    private fun stopAll() {
        broadcastEngine.stopBroadcast()
        server?.stop()
        server = null
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        _state.value = HostRuntimeState(isHosting = false)
    }

    override fun onDestroy() {
        stopAll()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Argus Hosting",
            NotificationManager.IMPORTANCE_LOW
        )
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this, 1,
            Intent(this, ArgusHostService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Argus is hosting")
            .setContentText(text)
            .setSmallIcon(R.drawable.argus_logo)
            .setContentIntent(openIntent)
            .addAction(Notification.Action.Builder(null, "Stop", stopIntent).build())
            .setOngoing(true)
            .build()
    }
}
