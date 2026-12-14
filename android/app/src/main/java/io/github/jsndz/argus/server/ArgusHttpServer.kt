package io.github.jsndz.argus.server

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.util.Base64
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import fi.iki.elonen.NanoHTTPD
import io.github.jsndz.argus.media.HlsBroadcastEngine
import io.github.jsndz.argus.media.MediaStoreManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream

/**
 * Embedded HTTP server exposing viewer endpoints (/watch, /api/status, /api/media,
 * /api/qr, /hls/live/index.m3u8, and HTTP 206 Range VOD streaming) without exposing
 * admin upload/delete controls.
 */
class ArgusHttpServer(
    private val context: Context,
    port: Int,
    private val mediaStore: MediaStoreManager,
    private val broadcastEngine: HlsBroadcastEngine,
    private val getActiveIp: () -> String
) : NanoHTTPD("0.0.0.0", port) {

    override fun serve(session: IHTTPSession): Response {
        val uri = session.uri ?: "/"
        return when {
            uri == "/" || uri == "/watch" -> serveAsset("public/watch.html", "text/html; charset=utf-8")
            uri == "/watch.js" -> serveAsset("public/watch.js", "application/javascript; charset=utf-8")
            uri == "/hls.min.js" -> serveAsset("public/hls.min.js", "application/javascript; charset=utf-8")
            uri == "/style.css" -> serveAsset("public/style.css", "text/css; charset=utf-8")
            uri == "/logo.svg" -> serveAsset("public/logo.svg", "image/svg+xml")
            uri == "/api/capabilities" -> jsonResponse(capabilitiesJson())
            uri == "/api/status" -> jsonResponse(statusJson())
            uri == "/api/media" -> jsonResponse(mediaListJson())
            uri == "/api/qr" -> serveQr(session)
            uri == "/hls/index.m3u8" || uri == "/hls/live/index.m3u8" -> serveLivePlaylist()
            uri.startsWith("/hls/live/") -> serveHlsSegment(uri.removePrefix("/hls/live/"))
            uri.startsWith("/api/media/") && uri.endsWith("/stream") -> {
                val id = uri.removePrefix("/api/media/").removeSuffix("/stream")
                serveVodRange(session, id)
            }
            else -> newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found")
        }
    }

    private fun capabilitiesJson() = JSONObject().apply {
        put("platform", "android")
        put("studio", false)
        put("upload", false)
        put("live", true)
        put("vod", true)
    }

    private fun statusJson(): JSONObject {
        val ip = getActiveIp()
        val activeStream = broadcastEngine.getActiveStreamJson()
        val activeStreams = JSONArray().apply {
            if (activeStream != null) put(activeStream)
        }
        val mediaArr = JSONArray().apply {
            mediaStore.getAll().forEach { put(it.toJson()) }
        }
        return JSONObject().apply {
            put("port", listeningPort)
            put("capabilities", capabilitiesJson())
            put("network", JSONObject().apply {
                put("selected", JSONObject().apply {
                    put("address", ip)
                    put("name", "android-wifi")
                })
            })
            put("media", mediaArr)
            put("streams", activeStreams)
            put("activeStreams", activeStreams)
            put("stream", JSONObject().apply {
                put("isStreaming", activeStream != null)
                put("filePath", activeStream?.optString("fileName") ?: JSONObject.NULL)
            })
        }
    }

    private fun mediaListJson() = JSONObject().apply {
        val arr = JSONArray()
        mediaStore.getAll().forEach { arr.put(it.toJson()) }
        put("media", arr)
    }

    private fun serveQr(session: IHTTPSession): Response {
        val ip = getActiveIp()
        val targetUrl = session.parms["text"] ?: "http://$ip:$listeningPort/watch"
        val matrix = QRCodeWriter().encode(targetUrl, BarcodeFormat.QR_CODE, 280, 280)
        val bmp = Bitmap.createBitmap(280, 280, Bitmap.Config.RGB_565)
        for (x in 0 until 280) {
            for (y in 0 until 280) {
                bmp.setPixel(x, y, if (matrix.get(x, y)) Color.BLACK else Color.WHITE)
            }
        }
        val baos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, baos)
        val dataUrl = "data:image/png;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        return jsonResponse(JSONObject().apply {
            put("qr", dataUrl)
            put("url", targetUrl)
        })
    }

    private fun serveLivePlaylist(): Response {
        val playlist = broadcastEngine.buildLivePlaylist()
            ?: return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "No active broadcast")
        return newFixedLengthResponse(Response.Status.OK, "application/vnd.apple.mpegurl", playlist).apply {
            addHeader("Cache-Control", "no-cache, no-store, must-revalidate")
            addHeader("Access-Control-Allow-Origin", "*")
        }
    }

    private fun serveHlsSegment(name: String): Response {
        val segFile = broadcastEngine.resolveSegment(name)
            ?: return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Segment not found")
        val fis = FileInputStream(segFile)
        return newFixedLengthResponse(Response.Status.OK, "video/mp2t", fis, segFile.length()).apply {
            addHeader("Access-Control-Allow-Origin", "*")
        }
    }

    private fun serveVodRange(session: IHTTPSession, id: String): Response {
        val item = mediaStore.getById(id)
            ?: return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Media not found")
        val file = File(item.path)
        if (!file.exists()) {
            return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "File missing")
        }

        val fileLen = file.length()
        val rangeHeader = session.headers["range"]
        if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
            val parts = rangeHeader.removePrefix("bytes=").split("-")
            val start = parts[0].toLongOrNull() ?: 0L
            val end = parts.getOrNull(1)?.toLongOrNull()?.coerceAtMost(fileLen - 1) ?: (fileLen - 1)
            if (start >= fileLen || start > end) {
                return newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE, MIME_PLAINTEXT, "").apply {
                    addHeader("Content-Range", "bytes */$fileLen")
                }
            }
            val len = end - start + 1
            val fis = FileInputStream(file).apply { skip(start) }
            val bounded: InputStream = object : InputStream() {
                private var remaining = len
                override fun read(): Int {
                    if (remaining <= 0) return -1
                    val b = fis.read()
                    if (b != -1) remaining--
                    return b
                }
                override fun read(b: ByteArray, off: Int, l: Int): Int {
                    if (remaining <= 0) return -1
                    val toRead = minOf(l.toLong(), remaining).toInt()
                    val n = fis.read(b, off, toRead)
                    if (n > 0) remaining -= n
                    return n
                }
                override fun close() = fis.close()
            }
            return newFixedLengthResponse(Response.Status.PARTIAL_CONTENT, item.mimeType, bounded, len).apply {
                addHeader("Content-Range", "bytes $start-$end/$fileLen")
                addHeader("Accept-Ranges", "bytes")
                addHeader("Access-Control-Allow-Origin", "*")
            }
        }

        val fis = FileInputStream(file)
        return newFixedLengthResponse(Response.Status.OK, item.mimeType, fis, fileLen).apply {
            addHeader("Accept-Ranges", "bytes")
            addHeader("Access-Control-Allow-Origin", "*")
        }
    }

    private fun serveAsset(assetPath: String, mime: String): Response {
        return try {
            val stream = context.assets.open(assetPath)
            val bytes = stream.readBytes()
            newFixedLengthResponse(Response.Status.OK, mime, bytes.inputStream(), bytes.size.toLong())
        } catch (_: Exception) {
            newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Asset not found: $assetPath")
        }
    }

    private fun jsonResponse(obj: JSONObject): Response =
        newFixedLengthResponse(Response.Status.OK, "application/json; charset=utf-8", obj.toString()).apply {
            addHeader("Access-Control-Allow-Origin", "*")
        }
}
