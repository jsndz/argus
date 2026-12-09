#include <jni.h>
#include <string>
#include <android/log.h>

#define LOG_TAG "ArgusSegmenter"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

#ifdef HAVE_FFMPEG
extern "C" {
#include <libavformat/avformat.h>
#include <libavutil/opt.h>
}

static int segment_mp4_to_hls(const char* input_path, const char* output_dir, int segment_sec) {
    AVFormatContext* in_ctx = nullptr;
    AVFormatContext* out_ctx = nullptr;
    int ret = avformat_open_input(&in_ctx, input_path, nullptr, nullptr);
    if (ret < 0) {
        LOGE("avformat_open_input failed: %d", ret);
        return -1;
    }

    if (avformat_find_stream_info(in_ctx, nullptr) < 0) {
        avformat_close_input(&in_ctx);
        return -2;
    }

    std::string playlist_path = std::string(output_dir) + "/index.m3u8";
    std::string segment_pattern = std::string(output_dir) + "/seg_%04d.ts";

    ret = avformat_alloc_output_context2(&out_ctx, nullptr, "hls", playlist_path.c_str());
    if (ret < 0 || !out_ctx) {
        avformat_close_input(&in_ctx);
        return -3;
    }

    av_opt_set_int(out_ctx->priv_data, "hls_time", segment_sec, 0);
    av_opt_set_int(out_ctx->priv_data, "hls_list_size", 0, 0);
    av_opt_set(out_ctx->priv_data, "hls_segment_filename", segment_pattern.c_str(), 0);

    int* stream_map = new int[in_ctx->nb_streams];
    int out_idx = 0;
    for (unsigned int i = 0; i < in_ctx->nb_streams; i++) {
        AVStream* in_stream = in_ctx->streams[i];
        AVCodecParameters* par = in_stream->codecpar;
        if (par->codec_type != AVMEDIA_TYPE_VIDEO && par->codec_type != AVMEDIA_TYPE_AUDIO) {
            stream_map[i] = -1;
            continue;
        }
        AVStream* out_stream = avformat_new_stream(out_ctx, nullptr);
        if (!out_stream) {
            delete[] stream_map;
            avformat_free_context(out_ctx);
            avformat_close_input(&in_ctx);
            return -4;
        }
        avcodec_parameters_copy(out_stream->codecpar, par);
        out_stream->codecpar->codec_tag = 0;
        stream_map[i] = out_idx++;
    }

    ret = avformat_write_header(out_ctx, nullptr);
    if (ret < 0) {
        LOGE("avformat_write_header failed: %d", ret);
        delete[] stream_map;
        avformat_free_context(out_ctx);
        avformat_close_input(&in_ctx);
        return -5;
    }

    AVPacket pkt;
    while (av_read_frame(in_ctx, &pkt) >= 0) {
        int mapped = (pkt.stream_index >= 0 && (unsigned)pkt.stream_index < in_ctx->nb_streams)
            ? stream_map[pkt.stream_index]
            : -1;
        if (mapped < 0) {
            av_packet_unref(&pkt);
            continue;
        }
        AVStream* in_s = in_ctx->streams[pkt.stream_index];
        AVStream* out_s = out_ctx->streams[mapped];
        pkt.stream_index = mapped;
        av_packet_rescale_ts(&pkt, in_s->time_base, out_s->time_base);
        pkt.pos = -1;

        if (av_interleaved_write_frame(out_ctx, &pkt) < 0) {
            av_packet_unref(&pkt);
            break;
        }
        av_packet_unref(&pkt);
    }

    av_write_trailer(out_ctx);
    delete[] stream_map;
    avformat_free_context(out_ctx);
    avformat_close_input(&in_ctx);
    return 0;
}
#endif

extern "C" JNIEXPORT jint JNICALL
Java_io_github_jsndz_argus_media_SegmenterBridge_nativeSegmentMp4(
    JNIEnv* env,
    jobject /* thiz */,
    jstring inputPath,
    jstring outputDir,
    jint segmentDurationSec) {

    const char* in = env->GetStringUTFChars(inputPath, nullptr);
    const char* out = env->GetStringUTFChars(outputDir, nullptr);

#ifdef HAVE_FFMPEG
    LOGI("Segmenting MP4 -> HLS: input=%s outputDir=%s duration=%d", in, out, segmentDurationSec);
    int rc = segment_mp4_to_hls(in, out, segmentDurationSec);
#else
    LOGI("FFmpeg native libs not linked; skipping HLS segmentation for %s", in);
    int rc = -1;
#endif

    env->ReleaseStringUTFChars(inputPath, in);
    env->ReleaseStringUTFChars(outputDir, out);
    return rc;
}
