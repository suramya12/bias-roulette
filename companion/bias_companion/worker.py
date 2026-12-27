"""One download, in a process of its own.

Reads one JSON job from the first line of stdin, writes one JSON event per line to stdout:
  {"type": "stage", "stage": "checking" | "downloading" | "converting" | "tagging"}
  {"type": "progress", "downloaded": int, "total": int | null, "speed": float | null, "eta": int | null}
  {"type": "checked"}
  {"type": "done", "path": str, "title": str, "artist": str}
  {"type": "stopped"}
  {"type": "error", "code": str, "message": str, "detail": str, "retry": bool}
A second line on stdin, or stdin closing, asks it to stop. Half-finished data stays in the job's
folder, so a paused job carries on where it was.

Asking YouTube about a video is the slow part. The answer is kept in the job's folder: a job with
"check": true stops there, and the next run of the same job goes straight to the download.
"""

from __future__ import annotations

import json
import re
import sys
import threading
import time
from pathlib import Path

from . import space

AUDIO = {"m4a": "bestaudio[ext=m4a]/bestaudio", "opus": "bestaudio[acodec=opus]/bestaudio", "mp3": "bestaudio"}
STEPS = {"ExtractAudio": "converting", "Merger": "converting", "Metadata": "tagging", "EmbedThumbnail": "tagging"}
HEIGHTS = (480, 720, 1080, 1440, 2160)
ANSWER = "youtube.json"
ANSWER_AGE = 3 * 3600  # YouTube's download addresses expire after about six hours

# First match wins. (code, pattern in the message of yt-dlp or the system, what the user reads, worth trying again by itself)
ERRORS = [
    ("limit", r"rate-limited|try again later|HTTP Error 429", "YouTube is limiting this connection because it asked for many videos. Continue in about an hour.", False),
    ("bot-check", r"not a bot|captcha", "YouTube wants proof that a person is asking, and the companion cannot give it. Continue in a few hours, or on another network.", False),
    ("private", r"private video", "This video is private.", False),
    ("members", r"members.only|join this channel|premium members", "This video is only for paying members.", False),
    ("age", r"confirm your age|age.restricted|inappropriate for some", "YouTube shows this video only to signed-in adults. The companion does not sign in.", False),
    ("region", r"your country|geo.?restrict|not made this video available", "This video is blocked in your country.", False),
    ("live", r"live event|premieres? in|is live", "Live streams and premieres cannot be saved.", False),
    ("drm", r"drm protected", "This video is copy-protected and cannot be saved.", False),
    ("gone", r"video unavailable|video is not available|video is unavailable|has been removed|account.*terminated|no longer available", "This video is no longer on YouTube.", False),
    ("space", r"no space left|disk full|winerror 112\b", "The drive is full. Free some space, then continue.", False),
    ("write", r"permission denied|access is denied|winerror (5|32)\b|read-only file system|unable to open for writing", "The file could not be written. Check that you may write to the folder and that no other program holds the file.", False),
    ("format", r"requested format is not available|no video formats", "YouTube offered no usable format. Updating yt-dlp usually fixes this.", False),
    ("refused", r"HTTP Error 403", "YouTube refused the download. Updating yt-dlp usually fixes this.", True),
    ("convert", r"postprocessing|conversion failed|ffmpeg|ffprobe", "ffmpeg could not finish the file. `bias-companion doctor` checks whether it is installed.", False),
    ("network", r"timed? ?out|getaddrinfo|name resolution|connection|network|HTTP Error 5\d\d|incomplete|unable to download", "YouTube could not be reached. Check the internet connection.", True),
]


def explain(text: str) -> dict:
    text = re.sub(r"\x1b\[[0-9;]*m", "", text)
    for code, pattern, message, retry in ERRORS:
        if re.search(pattern, text, re.I):
            return {"type": "error", "code": code, "message": message, "detail": text[:600], "retry": retry}
    return {"type": "error", "code": "unknown", "message": "The download failed.", "detail": text[:600], "retry": False}


def checked(folder: Path) -> bool:
    """Is YouTube's answer for this job here, and still good?"""
    try:
        # The file system's clock can be a moment ahead of ours.
        return -60 < time.time() - (folder / ANSWER).stat().st_mtime < ANSWER_AGE
    except OSError:
        return False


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


class NoRoom(RuntimeError):
    pass


def size_of(info: dict) -> int:
    """How much will be downloaded, over all files, or 0 when YouTube does not say."""
    parts = info.get("requested_formats") or [info]
    return sum(int(part.get("filesize") or part.get("filesize_approx") or 0) for part in parts)


def need_room(info: dict, folder: Path) -> None:
    """Stop before the first byte when the drive cannot take the file and the copy made while converting it."""
    size = size_of(info)
    if 2 * size + space.RESERVE > space.free(folder):
        raise NoRoom(f"“{info.get('title')}” needs about {space.size(2 * size)} while it is saved, and only {space.size(space.free(folder))} is free. "
                     f"{space.KEPT} Free some space, or cancel it, then continue.")


def run(job: dict, stop: threading.Event) -> None:
    from yt_dlp import YoutubeDL
    from yt_dlp.postprocessor.common import PostProcessor
    from yt_dlp.utils import DownloadCancelled

    from .toolcheck import js_runtimes

    folder = Path(job["folder"])
    folder.mkdir(parents=True, exist_ok=True)
    parts: dict[str, tuple[int, int]] = {}
    named: dict[str, str] = {}
    stage, expected = None, 0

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

    class Sizer(PostProcessor):
        def run(self, info):
            nonlocal expected
            expected = size_of(info)
            return [], info

    answer = folder / ANSWER
    if not checked(folder):
        enter("checking")
    with YoutubeDL(options(job, folder, js_runtimes(), on_progress, on_step)) as ydl:
        ydl.add_post_processor(Tagger(ydl), when="pre_process")
        ydl.add_post_processor(Sizer(ydl), when="before_dl")
        if checked(folder):
            info = json.loads(answer.read_text(encoding="utf-8"))
        else:
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={job['video_id']}", download=False)
            if info.get("live_status") in ("is_live", "is_upcoming"):
                raise RuntimeError("is live")
            need_room(info, folder)
            fresh = answer.with_suffix(".new")
            fresh.write_text(json.dumps(ydl.sanitize_info(info, remove_private_keys=True)), encoding="utf-8")
            fresh.replace(answer)
        if stop.is_set():
            raise DownloadCancelled("stopped")
        if job.get("check"):
            emit({"type": "checked"})
            return
        try:
            info = ydl.process_ie_result(info, download=True)
        except Exception:
            if not stop.is_set():
                answer.unlink(missing_ok=True)  # it may be the answer that is out of date: ask again next time
            raise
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
        if isinstance(error, NoRoom):
            emit({"type": "error", "code": "space", "message": str(error), "detail": "", "retry": False})
        else:
            emit(explain(str(error) or type(error).__name__))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
