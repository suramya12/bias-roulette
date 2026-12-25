"""Show a saved file in the system's file manager."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path


def command(path: Path, platform: str = sys.platform) -> list[str] | str | None:
    """What to run so that the file manager opens with `path` selected, or the folder when it is one."""
    folder = path.is_dir()
    if platform == "win32":
        explorer = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "explorer.exe")
        # Explorer reads its own command line: the quotes belong around the path, not around the whole argument.
        return f'"{explorer}" "{path}"' if folder else f'"{explorer}" /select,"{path}"'
    if platform == "darwin":
        return ["open", str(path)] if folder else ["open", "-R", str(path)]
    # Linux has no common way to select a file, so the folder is opened.
    opener = shutil.which("xdg-open")
    return [opener, str(path if folder else path.parent)] if opener else None


def show(path: Path) -> bool:
    run = command(path)
    if not run:
        return False
    try:
        subprocess.Popen(run, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        return False
    return True
