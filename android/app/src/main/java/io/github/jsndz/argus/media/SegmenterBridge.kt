package io.github.jsndz.argus.media

import java.io.File

/**
 * JNI bridge to native FFmpeg libavformat HLS segmenter.
 */
object SegmenterBridge {
    private var loadError: String? = null

    private val loaded: Boolean = try {
        System.loadLibrary("avutil")
        System.loadLibrary("avcodec")
        System.loadLibrary("avformat")
        System.loadLibrary("argus_segmenter")
        true
    } catch (e: UnsatisfiedLinkError) {
        loadError = e.message
        false
    }

    private external fun nativeSegmentMp4(
        inputPath: String,
        outputDir: String,
        segmentDurationSec: Int
    ): Int

    fun isAvailable(): Boolean = loaded
    fun getLoadError(): String? = loadError

    fun segmentToHls(inputMp4: File, outputDir: File, segmentDurationSec: Int = 2): Boolean {
        if (!loaded) return false
        outputDir.mkdirs()
        return nativeSegmentMp4(inputMp4.absolutePath, outputDir.absolutePath, segmentDurationSec) == 0
    }
}
