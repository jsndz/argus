package io.github.jsndz.argus.media

import android.os.SystemClock
import org.json.JSONObject
import java.io.File

/**
 * Generates a moving live HLS playlist from prepared segments using a monotonic
 * playback clock, increasing sequence numbers, and discontinuities at loop boundaries.
 */
class HlsBroadcastEngine {
    @Volatile
    private var activeItem: MediaItem? = null

    @Volatile
    private var hlsDir: File? = null

    @Volatile
    private var segments: List<File> = emptyList()

    @Volatile
    private var startedElapsedMs: Long = 0L

    private val segmentDurationSec = 2
    private val windowSize = 6

    @Synchronized
    fun startBroadcast(item: MediaItem, itemHlsDir: File): Boolean {
        val segFiles = itemHlsDir.listFiles { f ->
            f.isFile && (f.name.endsWith(".ts") || f.name.endsWith(".m4s"))
        }?.sortedBy { it.name } ?: emptyList()

        if (segFiles.isEmpty()) {
            stopBroadcast()
            return false
        }

        activeItem = item
        hlsDir = itemHlsDir
        segments = segFiles
        startedElapsedMs = SystemClock.elapsedRealtime()
        return true
    }

    @Synchronized
    fun stopBroadcast() {
        activeItem = null
        hlsDir = null
        segments = emptyList()
        startedElapsedMs = 0L
    }

    fun isBroadcasting(): Boolean = activeItem != null

    fun getActiveStreamJson(): JSONObject? {
        val item = activeItem ?: return null
        return JSONObject().apply {
            put("id", "live")
            put("name", item.originalName)
            put("fileId", item.id)
            put("fileName", item.originalName)
            put("status", "active")
            put("mode", "direct-copy")
            put("hlsPath", "/hls/live/index.m3u8")
        }
    }

    fun buildLivePlaylist(): String? {
        if (activeItem == null || segments.isEmpty()) return null
        val elapsedSec = ((SystemClock.elapsedRealtime() - startedElapsedMs) / 1000L).coerceAtLeast(0L)
        val totalTicks = elapsedSec / segmentDurationSec
        val totalSegs = segments.size
        val windowStart = (totalTicks - windowSize + 1).coerceAtLeast(0L)

        val sb = StringBuilder()
        sb.append("#EXTM3U\n")
        sb.append("#EXT-X-VERSION:3\n")
        sb.append("#EXT-X-TARGETDURATION:$segmentDurationSec\n")
        sb.append("#EXT-X-MEDIA-SEQUENCE:$windowStart\n")

        for (seq in windowStart..totalTicks) {
            val idx = (seq % totalSegs).toInt()
            if (seq > 0 && idx == 0) {
                sb.append("#EXT-X-DISCONTINUITY\n")
            }
            sb.append("#EXTINF:$segmentDurationSec.000,\n")
            sb.append("${segments[idx].name}\n")
        }
        return sb.toString()
    }

    fun resolveSegment(filename: String): File? {
        val dir = hlsDir ?: return null
        val safeName = File(filename).name
        val candidate = File(dir, safeName)
        return if (candidate.exists() && candidate.isFile) candidate else null
    }
}
