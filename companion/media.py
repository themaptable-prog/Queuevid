"""Frame timing and clip rendering for the optional Queuevid companion."""
import bisect
import functools
import json
import math
import os
from pathlib import Path
import select
import shutil
import subprocess

# Accept local media demuxers, excluding network protocols and playlist readers.
_INPUT = [
    "-protocol_whitelist", "file",
    "-format_whitelist", (
        "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,mp3,aac,ogg,flac,"
        "wav,wv,asf,flv,aiff,ape,amr,ac3,eac3,h264,hevc,ivf,mxf,w64,au,dts,"
        "mpegvideo,m4v,loas,voc,tta,dsf,rm,wavpack,caf"
    ),
]


def executable(name):
    suffix = ".exe" if os.name == "nt" else ""
    bundled = Path(__file__).parent / "bin" / (name + suffix)
    path = str(bundled) if bundled.is_file() else shutil.which(name)
    if not path:
        raise ValueError(f"Missing {name}. On Debian, install the ffmpeg package (apt install ffmpeg) and retry.")
    return path


def run(command, connection=None):
    """Allow browser cancellation to stop long transcodes."""
    with subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE) as job:
        try:
            while True:
                try:
                    result, error = job.communicate(timeout=0.6)
                    break
                except subprocess.TimeoutExpired:
                    if connection and select.select([connection], [], [], 0)[0]:
                        raise ConnectionAbortedError
        finally:
            if job.poll() is None:
                job.kill()
                job.communicate()
    if job.returncode:
        explanation = error.decode("utf-8", errors="replace").strip().splitlines()
        reason = explanation[-1] if explanation else "Check the source and available disk space."
        raise ValueError(f"Media processing failed. {reason[:260]}")
    return result


def probe(path, options):
    return run([executable("ffprobe"), "-v", "error", *_INPUT, *options, str(path)])


@functools.lru_cache(maxsize=32)
def inspect(path, modified):
    data = json.loads(probe(path, [
        "-show_entries", "format=start_time,duration:stream=codec_type:stream_disposition=attached_pic",
        "-of", "json",
    ]))
    video = any(stream["codec_type"] == "video" and
                not stream.get("disposition", {}).get("attached_pic")
                for stream in data["streams"])
    audio = sum(stream["codec_type"] == "audio" for stream in data["streams"])
    if not video and not audio:
        raise ValueError("This file contains no playable audio or video stream.")
    timeline = data.get("format", {})
    return video, audio, float(timeline.get("start_time", 0)), float(timeline.get("duration", 0))


@functools.lru_cache(maxsize=16)
def frame_times(path, modified, start, end):
    """Decode a small overlapping window, even for multi-hour files."""
    _, _, offset, _ = inspect(path, modified)
    left = f"{start + offset:.6f}" if start > 0 else ""
    right = f"{end + offset:.6f}" if end else ""
    interval = ["-read_intervals", left + "%" + right] if left or right else []
    raw = probe(path, [
        "-select_streams", "V:0", *interval, "-show_frames", "-show_entries", "frame=best_effort_timestamp_time",
        "-of", "csv=p=0", "-threads", "2",
    ])
    times = []
    for line in raw.splitlines():
        try:
            value = float(line.split(b",", 1)[0]) - offset
        except ValueError:
            continue  # non-timestamp side data
        if math.isfinite(value) and value >= -1e-6 and (not times or value > times[-1]):
            times.append(max(0, value))
    return times


def frame_at(path, seconds, direction):
    if direction not in (-1, 0, 1) or not math.isfinite(seconds):
        raise ValueError("Invalid frame request.")
    modified = path.stat().st_mtime_ns
    video, _, _, duration = inspect(path, modified)
    if not video:
        raise ValueError("Frame stepping requires a video track.")
    seconds = max(0, min(seconds, duration) if duration else seconds)
    block = 4 * math.floor(seconds / 4)
    start = max(0, block - 1)
    end = block + 5 if not duration or block + 5 < duration else None
    times = frame_times(path, modified, start, end)
    # Sparse slideshows can have no adjacent frame in a five-second span.
    if start and (len(times) < 2 or seconds < times[1]):
        start = 0
        times = frame_times(path, modified, start, end)
    if end and (not times or seconds >= times[-1] - 0.000002):
        times = frame_times(path, modified, start, None)
    if not times:
        raise ValueError("The video has no readable frame timestamps.")
    current = max(0, bisect.bisect_right(times, seconds + 0.000002) - 1)
    return times[min(len(times) - 1, max(0, current + direction))]


def thumbnail(path, seconds, connection):
    return run([executable("ffmpeg"), "-nostdin", "-v", "error", "-ss", str(seconds), *_INPUT,
                "-threads", "1", "-i", str(path), "-map", "0:V:0", "-frames:v", "1",
                "-vf", "scale=184:112:force_original_aspect_ratio=decrease", "-threads", "1",
                "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"], connection)


def render(path, settings, target, connection=None):
    video, audio, _, _ = inspect(path, path.stat().st_mtime_ns)
    track = int(settings.get("audioTrack", 0))
    if track < 0 or (audio and track >= audio):
        raise ValueError("Choose an available audio track.")
    fast = settings.get("fast") is True
    command = [executable("ffmpeg"), "-nostdin", "-v", "error"]
    if "start" in settings:
        start, end = float(settings["start"]), float(settings["end"])
        if not 0 <= start < end < math.inf:
            raise ValueError("Choose a valid clip range.")
        command.extend(["-ss", f"{start:.6f}"])
    command.extend([*_INPUT, "-i", str(path)])
    if "start" in settings:
        command.extend(["-t", f"{end - start:.6f}"])
    if video:
        command.extend(["-map", "0:V:0"])
    if audio:
        command.extend(["-map", f"0:a:{track}"])
    command.extend(["-map_metadata", "-1", "-map_chapters", "-1"])
    if fast:
        result = target.with_suffix(".mkv" if video else ".mka")
        command.extend(["-c", "copy", "-avoid_negative_ts", "make_zero"])
    elif settings.get("webm") is True:
        result = target.with_suffix(".webm")
        if video:
            command.extend(["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "7",
                            "-row-mt", "1", "-threads", "3", "-crf", "30", "-b:v", "0",
                            "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p"])
        if audio:
            command.extend(["-c:a", "libopus", "-b:a", "128k", "-ar", "48000"])
    else:
        result = target.with_suffix(".mp4" if video else ".m4a")
        if video:
            command.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                            "-threads", "3", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                            "-pix_fmt", "yuv420p", "-fps_mode", "passthrough",
                            "-enc_time_base:v", "1:1000000"])
            if "start" in settings:
                # With presentation-order packets, the last frame has no later
                # NEXT_PTS. Hold it to the requested end even on sparse VFR clips.
                duration = f"{end - start:.6f}"
                timing = rf"setts=duration=if(lte(NEXT_PTS\,PTS)\,{duration}/TB-PTS\,DURATION)"
                command.extend(["-bf:v", "0", "-bsf:v", timing])
        if audio:
            command.extend(["-c:a", "aac", "-b:a", "256k"])
        command.extend(["-movflags", "+faststart"])
    run([*command, str(result)], connection)
    return result
