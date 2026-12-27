"""Free space, and how much a song is likely to need."""

from __future__ import annotations

import shutil
from pathlib import Path

RESERVE = 300_000_000  # always left free on the drive
# What a four-minute song takes, roughly. Used until three songs of that form are saved here; then their average is.
TYPICAL = {
    ("audio", "m4a"): 4e6, ("audio", "opus"): 4e6, ("audio", "mp3"): 8e6,
    ("video", "480"): 30e6, ("video", "720"): 60e6, ("video", "1080"): 120e6, ("video", "1440"): 300e6, ("video", "2160"): 600e6,
}


def free(folder: Path) -> int:
    return shutil.disk_usage(folder).free


def size(count: float) -> str:
    if count >= 1e9:
        return f"{count / 1e9:.1f} GB"
    return f"{count / 1e6:.{0 if count >= 1e7 else 1}f} MB"


KEPT = f"{size(RESERVE)} always stay free on the drive."  # without it, "needs 18 MB, and only 300 MB is free" makes no sense
