"""Find the outside programs a download needs, and say plainly what is missing."""

from __future__ import annotations

import datetime as dt
import re
import shutil
import subprocess
import sys
from importlib import metadata

# The runtimes yt-dlp can use to solve YouTube's player challenge, best first, with the oldest version it accepts.
JS_RUNTIMES = {"deno": (2, 3, 0), "node": (22, 0, 0)}
STALE_AFTER_DAYS = 90


def _version_of(command: list[str]) -> tuple[int, ...] | None:
    try:
        flags = {"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}
        out = subprocess.run(command, capture_output=True, text=True, timeout=10, **flags).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    found = re.search(r"(\d+)\.(\d+)(?:\.(\d+))?", out)
    return tuple(int(part or 0) for part in found.groups()) if found else None


def _package(name: str) -> str | None:
    try:
        return metadata.version(name)
    except metadata.PackageNotFoundError:
        return None


def js_runtimes() -> dict[str, dict[str, str]]:
    """The js_runtimes option for yt-dlp. Node has to be named or yt-dlp ignores it."""
    found = {}
    for name, oldest in JS_RUNTIMES.items():
        path = shutil.which(name)
        version = path and _version_of([path, "--version"])
        if version and version >= oldest:
            found[name] = {"path": path}
    return found


def check(today: dt.date | None = None) -> dict:
    """What is installed, and a list of problems in plain words with the command that fixes each."""
    ytdlp = _package("yt-dlp")
    runtimes = js_runtimes()
    report = {
        "yt_dlp": ytdlp,
        "yt_dlp_ejs": _package("yt-dlp-ejs"),
        "ffmpeg": shutil.which("ffmpeg"),
        "ffprobe": shutil.which("ffprobe"),
        "js_runtime": next(iter(runtimes), None),
        "update": f'"{sys.executable}" -m pip install --upgrade "yt-dlp[default]"',
        "problems": [],
    }
    problems = report["problems"]
    update = report["update"]
    if not ytdlp or not report["yt_dlp_ejs"]:
        problems.append({"blocking": True, "text": "yt-dlp or its YouTube helper is missing.", "fix": update})
    else:
        try:
            released = dt.date(*(int(part) for part in ytdlp.split(".")[:3]))
            age = ((today or dt.date.today()) - released).days
            if age > STALE_AFTER_DAYS:
                problems.append({"blocking": False, "text": f"yt-dlp is {age} days old. YouTube changes often, so old versions stop working.", "fix": update})
        except ValueError:
            pass
    if not report["ffmpeg"] or not report["ffprobe"]:
        problems.append({"blocking": True, "text": "ffmpeg and ffprobe were not found on PATH. They convert, tag and add the cover.", "fix": "Install ffmpeg: https://ffmpeg.org/download.html"})
    if not runtimes:
        problems.append({"blocking": True, "text": "YouTube needs a JavaScript runtime: Deno 2.3 or newer, or Node.js 22 or newer.", "fix": "Install Deno: https://docs.deno.com/runtime/getting_started/installation/"})
    return report
