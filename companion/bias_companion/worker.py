"""One download, in a process of its own.

Reads one JSON job from the first line of stdin, writes one JSON event per line to stdout:
  {"type": "stage", "stage": "checking" | "downloading" | "converting" | "tagging"}
  {"type": "progress", "downloaded": int, "total": int | null, "speed": float | null, "eta": int | null}
  {"type": "done", "path": str, "title": str, "artist": str}
  {"type": "stopped"}
  {"type": "error", "code": str, "message": str, "detail": str, "retry": bool}
A second line on stdin, or stdin closing, asks it to stop. Half-finished data stays in the job's
folder, so a paused job carries on where it was.
"""

from __future__ import annotations

import json
import re
import sys
import threading
from pathlib import Path

AUDIO = {"m4a": "bestaudio[ext=m4a]/bestaudio", "opus": "bestaudio[acodec=opus]/bestaudio", "mp3": "bestaudio"}
STEPS = {"ExtractAudio": "converting", "Merger": "converting", "Metadata": "tagging", "EmbedThumbnail": "tagging"}
HEIGHTS = (480, 720, 1080, 1440, 2160)

# First match wins. (code, pattern in yt-dlp's message, what the user reads, worth trying again)
ERRORS = [
    ("bot-check", r"not a bot|HTTP Error 429", "YouTube is asking this connection to prove it is not a bot. Wait a while, then retry.", False),
    ("private", r"private video", "This video is private.", False),
    ("age", r"confirm your age|age.restricted", "YouTube only shows this video to signed-in adults.", False),
    ("region", r"your country|geo.?restrict|not made this video available", "This video is blocked in your region.", False),
    ("live", r"live event|premieres? in|is live", "Live streams and premieres cannot be saved.", False),
    ("gone", r"video unavailable|video is not available|video is unavailable|has been removed|account.*terminated|no longer available", "This video is no longer on YouTube.", False),
    ("disk", r"no space left|permission denied|winerror (5|112)\b", "The file could not be written. Check free space and the folder's permissions.", False),
    ("format", r"requested format is not available|no video formats", "YouTube offered no usable format. Updating yt-dlp usually fixes this.", False),
    ("refused", r"HTTP Error 403", "YouTube refused the download. Updating yt-dlp usually fixes this.", True),
    ("network", r"timed? ?out|getaddrinfo|name resolution|connection|network|HTTP Error 5\d\d|incomplete|unable to download", "The connection to YouTube failed.", True),
]


def explain(text: str) -> dict:
    for code, pattern, message, retry in ERRORS:
        if re.search(pattern, text, re.I):
            return {"type": "error", "code": code, "message": message, "detail": text[:600], "retry": retry}
    return {"type": "error", "code": "unknown", "message": "The download failed.", "detail": text[:600], "retry": False}


def emit(event: dict) -> None:
    sys.stdout.write(json.dumps(event) + "\n")
    sys.stdout.flush()


class Log:
    """yt-dlp's own messages go to stderr. stdout carries events only."""

    def debug(self, message):
        pass

    info = debug

    def warning(self, message):
        print("warning:", message, file=sys.stderr, flush=True)

    def error(self, message):
        print("error:", message, file=sys.stderr, flush=True)


def options(job: dict, folder: Path, runtimes: dict, on_progress, on_step) -> dict:
    opts = {
        "paths": {"home": str(folder)}, "outtmpl": {"default": "media.%(ext)s"},
        "logger": Log(), "color": "never", "noprogress": True, "noplaylist": True, "js_runtimes": runtimes,
        "retries": 5, "fragment_retries": 5, "socket_timeout": 20, "writethumbnail": True,
        "progress_hooks": [on_progress], "postprocessor_hooks": [on_step],
    }
    steps = [{"key": "FFmpegThumbnailsConvertor", "format": "jpg", "when": "before_dl"}]
    if job["kind"] == "audio":
        opts["format"] = AUDIO[job["quality"]]
        steps.append({"key": "FFmpegExtractAudio", "preferredcodec": job["quality"], "preferredquality": "0"})
    else:
        opts["format"] = "bestvideo*+bestaudio/best"
        opts["format_sort"] = [f"res:{int(job['quality'])}", "vcodec:h264", "acodec:aac"]
        opts["merge_output_format"] = "mp4"
    steps += [{"key": "FFmpegMetadata", "add_metadata": True, "add_chapters": False}, {"key": "EmbedThumbnail"}]
    opts["postprocessors"] = steps
    return opts


def tags(job: dict, info: dict) -> dict:
    """The game's own names win over the upload's, and the description is left out."""
    return {
        "meta_title": job.get("title") or info.get("track") or info.get("title") or job["video_id"],
        "meta_artist": job.get("artist") or info.get("artist") or info.get("channel") or "",
        "meta_album": job.get("album") or info.get("album") or "",
        "meta_date": job.get("year") or str(info.get("release_year") or (info.get("upload_date") or "")[:4]),
        "meta_genre": job.get("genre") or "",
        "meta_comment": f"https://www.youtube.com/watch?v={job['video_id']}",
        "meta_description": "", "meta_synopsis": "", "meta_purl": "",
    }


def run(job: dict, stop: threading.Event) -> None:
    from yt_dlp import YoutubeDL
    from yt_dlp.postprocessor.common import PostProcessor
    from yt_dlp.utils import DownloadCancelled

    from .toolcheck import js_runtimes

    folder = Path(job["folder"])
    folder.mkdir(parents=True, exist_ok=True)
    parts: dict[str, tuple[int, int]] = {}
    named: dict[str, str] = {}
    stage = None

    def enter(name: str) -> None:
        nonlocal stage
        if stop.is_set():
            raise DownloadCancelled("stopped")
        if stage != name:
            stage = name
            emit({"type": "stage", "stage": name})

    def on_progress(event: dict) -> None:
        enter("downloading")
        info = event.get("info_dict") or {}
        done = event.get("downloaded_bytes") or 0
        size = event.get("total_bytes") or event.get("total_bytes_estimate") or 0
        parts[str(info.get("format_id"))] = (done, max(done, int(size)))
        # A video arrives as a picture file and a sound file: one bar covers both.
        expected = sum(int(f.get("filesize") or f.get("filesize_approx") or 0) for f in info.get("requested_formats") or [])
        total = max(expected, sum(size for _, size in parts.values()))
        emit({"type": "progress", "downloaded": sum(done for done, _ in parts.values()), "total": total or None,
              "speed": event.get("speed"), "eta": event.get("eta")})

    def on_step(event: dict) -> None:
        name = STEPS.get(event.get("postprocessor"))
        if name and event.get("status") == "started":
            enter(name)

    class Tagger(PostProcessor):
        def run(self, info):
            named.update(tags(job, info))
            info.update(named)
            return [], info

    enter("checking")
    with YoutubeDL(options(job, folder, js_runtimes(), on_progress, on_step)) as ydl:
        ydl.add_post_processor(Tagger(ydl), when="pre_process")
        info = ydl.extract_info(f"https://www.youtube.com/watch?v={job['video_id']}", download=False)
        if info.get("live_status") in ("is_live", "is_upcoming"):
            raise RuntimeError("is live")
        if stop.is_set():
            raise DownloadCancelled("stopped")
        info = ydl.process_ie_result(info, download=True)
    path = Path(info["requested_downloads"][0]["filepath"])
    if not path.is_file() or not path.stat().st_size:
        raise RuntimeError("no file was written")
    emit({"type": "done", "path": str(path), "title": named["meta_title"], "artist": named["meta_artist"]})


def main() -> int:
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    job = json.loads(sys.stdin.readline())
    stop = threading.Event()

    def watch() -> None:
        sys.stdin.readline()
        stop.set()

    threading.Thread(target=watch, daemon=True).start()
    try:
        run(job, stop)
        return 0
    except BaseException as error:  # the parent needs an answer whatever went wrong
        if stop.is_set():
            emit({"type": "stopped"})
            return 0
        emit(explain(str(error) or type(error).__name__))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
