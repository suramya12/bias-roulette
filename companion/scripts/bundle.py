"""Build a package that contains the companion and the game, for a computer without this repository.

    python companion/scripts/bundle.py [OUTPUT_FOLDER]

It is for your own computers. The game's artwork, photos and song data are not covered by the code's
licence, so do not publish the package.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

COMPANION = Path(__file__).resolve().parents[1]
GAME = COMPANION.parent


def copy_game(target: Path) -> int:
    """Copy exactly the files the public site has, plus the list itself. Returns how many."""
    listed = json.loads((GAME / "site-files.json").read_text(encoding="utf-8"))
    for name in ["site-files.json", *listed]:
        source, to = GAME / name, target / name
        if source.is_dir():
            shutil.copytree(source, to)
        else:
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, to)
    return sum(file.is_file() for file in target.rglob("*"))


def main() -> int:
    output = Path(sys.argv[1] if len(sys.argv) > 1 else COMPANION / "dist").resolve()
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp) / "companion"
        shutil.copytree(COMPANION / "bias_companion", work / "bias_companion", ignore=shutil.ignore_patterns("__pycache__", "site"))
        for name in ("pyproject.toml", "README.md"):
            shutil.copyfile(COMPANION / name, work / name)
        count = copy_game(work / "bias_companion" / "site")
        subprocess.run([sys.executable, "-m", "pip", "wheel", "--quiet", "--no-deps", "--wheel-dir", str(output), str(work)], check=True)
    wheel = max(output.glob("bias_roulette_companion-*.whl"), key=lambda file: file.stat().st_mtime)
    print(f"{wheel}\n{count} game files, {wheel.stat().st_size / 1e6:.1f} MB. Install it with:\n  python -m pip install \"{wheel}\"")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
