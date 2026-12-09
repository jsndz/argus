cmake_minimum_required(VERSION 3.22.1)
project("argus_segmenter" LANGUAGES CXX)

add_library(argus_segmenter SHARED argus_segmenter.cpp)

# Enforce 16 KB ELF page-size alignment required for Android 15/16+
target_link_options(argus_segmenter PRIVATE "-Wl,-z,max-page-size=16384")

set(FFMPEG_DIR "${CMAKE_CURRENT_SOURCE_DIR}/ffmpeg/${ANDROID_ABI}")
if(EXISTS "${FFMPEG_DIR}/include/libavformat/avformat.h")
    message(STATUS "Argus: Linking prebuilt FFmpeg from ${FFMPEG_DIR}")
    target_compile_definitions(argus_segmenter PRIVATE HAVE_FFMPEG=1)
    target_include_directories(argus_segmenter PRIVATE "${FFMPEG_DIR}/include")
    target_link_libraries(argus_segmenter
        "${FFMPEG_DIR}/lib/libavformat.so"
        "${FFMPEG_DIR}/lib/libavcodec.so"
        "${FFMPEG_DIR}/lib/libavutil.so"
    )
else()
    message(STATUS "Argus: Prebuilt FFmpeg not found in ${FFMPEG_DIR}; building VOD-only fallback")
endif()

find_library(log-lib log)
target_link_libraries(argus_segmenter ${log-lib})
