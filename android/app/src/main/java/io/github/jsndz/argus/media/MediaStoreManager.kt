package io.github.jsndz.argus.media

import android.content.Context
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID

data class MediaItem(
    val id: String,
    val filename: String,
    val originalName: String,
    val size: Long,
    val mimeType: String,
    val uploadedAt: String,
    val path: String,
    val durationMs: Long,
    val segmentCount: Int
) {
    fun toJson(includePath: Boolean = false): JSONObject = JSONObject().apply {
        put("id", id)
        put("filename", filename)
        put("originalName", originalName)
        put("size", size)
        put("mimeType", mimeType)
        put("uploadedAt", uploadedAt)
        put("durationMs", durationMs)
        put("segmentCount", segmentCount)
        if (includePath) put("path", path)
    }
}

sealed class ImportResult {
    data class Success(val item: MediaItem) : ImportResult()
    data class Error(val message: String) : ImportResult()
}

/**
 * Manages app-owned MP4 storage, H.264/AAC codec validation via MediaExtractor,
 * and persistent library metadata across restarts.
 */
class MediaStoreManager(private val context: Context) {
    private val mediaDir = File(context.filesDir, "argus_media").apply { mkdirs() }
    private val hlsRootDir = File(context.filesDir, "argus_hls").apply { mkdirs() }
    private val metadataFile = File(mediaDir, "metadata.json")
    private val items = linkedMapOf<String, MediaItem>()

    init {
        loadMetadata()
    }

    @Synchronized
    fun getAll(): List<MediaItem> {
        loadMetadata()
        return items.values.toList().reversed()
    }

    @Synchronized
    fun getById(id: String): MediaItem? {
        return items[id] ?: run {
            loadMetadata()
            items[id]
        }
    }

    fun getHlsDir(id: String): File = File(hlsRootDir, id)

    fun importFromUri(
        uri: Uri,
        isCancelled: () -> Boolean = { false },
        onProgress: (Float) -> Unit = {}
    ): ImportResult {
        val resolver = context.contentResolver
        val displayName = queryDisplayName(uri) ?: "video_${System.currentTimeMillis()}.mp4"
        val id = "${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}"
        val destFile = File(mediaDir, "$id.mp4")

        try {
            val totalBytes = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
            resolver.openInputStream(uri)?.use { input ->
                FileOutputStream(destFile).use { output ->
                    val buffer = ByteArray(256 * 1024)
                    var copied = 0L
                    while (true) {
                        if (isCancelled()) {
                            destFile.delete()
                            return ImportResult.Error("Import cancelled.")
                        }
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        copied += read
                        if (totalBytes > 0) {
                            onProgress((copied.toFloat() / totalBytes.toFloat()).coerceIn(0f, 0.8f))
                        }
                    }
                }
            } ?: return ImportResult.Error("Unable to open selected file.")

            val validation = validateMp4Codecs(destFile)
            if (!validation.valid) {
                destFile.delete()
                return ImportResult.Error(validation.reason)
            }

            onProgress(0.85f)
            val hlsDir = getHlsDir(id)
            SegmenterBridge.segmentToHls(destFile, hlsDir)
            val segCount = hlsDir.listFiles { f -> f.name.endsWith(".ts") || f.name.endsWith(".m4s") }?.size ?: 0

            onProgress(1f)
            val item = MediaItem(
                id = id,
                filename = destFile.name,
                originalName = displayName,
                size = destFile.length(),
                mimeType = "video/mp4",
                uploadedAt = java.time.Instant.now().toString(),
                path = destFile.absolutePath,
                durationMs = validation.durationMs,
                segmentCount = segCount
            )
            synchronized(this) {
                items[id] = item
                saveMetadata()
            }
            return ImportResult.Success(item)
        } catch (e: IOException) {
            destFile.delete()
            val msg = if (e.message?.contains("ENOSPC", ignoreCase = true) == true) {
                "Insufficient storage space on device."
            } else {
                "Failed to import video: ${e.message}"
            }
            return ImportResult.Error(msg)
        }
    }

    @Synchronized
    fun deleteById(id: String): Boolean {
        val removed = items.remove(id) ?: return false
        File(removed.path).delete()
        getHlsDir(id).deleteRecursively()
        saveMetadata()
        return true
    }

    private data class CodecValidation(
        val valid: Boolean,
        val reason: String,
        val durationMs: Long = 0L
    )

    private fun validateMp4Codecs(file: File): CodecValidation {
        val extractor = MediaExtractor()
        return try {
            extractor.setDataSource(file.absolutePath)
            var hasH264 = false
            var unsupportedVideo: String? = null
            var unsupportedAudio: String? = null
            var maxDurationUs = 0L

            for (i in 0 until extractor.trackCount) {
                val format = extractor.getTrackFormat(i)
                val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
                if (format.containsKey(MediaFormat.KEY_DURATION)) {
                    maxDurationUs = maxOf(maxDurationUs, format.getLong(MediaFormat.KEY_DURATION))
                }
                when {
                    mime.startsWith("video/") -> {
                        if (mime == MediaFormat.MIMETYPE_VIDEO_AVC) {
                            hasH264 = true
                        } else {
                            unsupportedVideo = mime
                        }
                    }
                    mime.startsWith("audio/") -> {
                        if (mime != MediaFormat.MIMETYPE_AUDIO_AAC) {
                            unsupportedAudio = mime
                        }
                    }
                }
            }

            when {
                !hasH264 -> CodecValidation(
                    false,
                    "Unsupported video codec (${unsupportedVideo ?: "none"}). Please use an MP4 with H.264 video."
                )
                unsupportedAudio != null -> CodecValidation(
                    false,
                    "Unsupported audio codec ($unsupportedAudio). Please use AAC audio or silent H.264 MP4."
                )
                else -> CodecValidation(true, "OK", maxDurationUs / 1000L)
            }
        } catch (e: Exception) {
            CodecValidation(false, "Unreadable MP4 file: ${e.message}")
        } finally {
            extractor.release()
        }
    }

    private fun queryDisplayName(uri: Uri): String? {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) return cursor.getString(idx)
                }
            }
        return null
    }

    private fun loadMetadata() {
        if (!metadataFile.exists()) return
        try {
            val arr = JSONArray(metadataFile.readText())
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val filename = obj.getString("filename")
                val path = obj.optString("path").ifEmpty { File(mediaDir, filename).absolutePath }
                if (File(path).exists()) {
                    val item = MediaItem(
                        id = obj.getString("id"),
                        filename = filename,
                        originalName = obj.getString("originalName"),
                        size = obj.getLong("size"),
                        mimeType = obj.optString("mimeType", "video/mp4"),
                        uploadedAt = obj.getString("uploadedAt"),
                        path = path,
                        durationMs = obj.optLong("durationMs", 0L),
                        segmentCount = obj.optInt("segmentCount", 0)
                    )
                    items[item.id] = item
                }
            }
        } catch (_: Exception) {
            // Reset corrupt metadata cleanly
        }
    }

    private fun saveMetadata() {
        val arr = JSONArray()
        items.values.forEach { arr.put(it.toJson(includePath = true)) }
        metadataFile.writeText(arr.toString(2))
    }
}
