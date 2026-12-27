"""The game itself, served from this computer with the companion's own script added.

Only files listed in site-files.json (the same list `npm run build` publishes) can be read. The
download controls exist only in the page this module hands out: the public site has no trace of them.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json",
}
# The public site's offline worker would go on answering with its own copies of the pages, without the companion.
NEVER = {"sw.js"}
# What a published file can be called. Any other path is refused before the file system hears of it: on Windows,
# to look whether \\host\share\file exists is already to contact that host.
PLAIN = re.compile(r"[\w-][\w.-]*(/[\w-][\w.-]*)*")
PROGRESS = "src/progress.js"
# The game says it on the page of a song without a singer. In the name of a file it is no part of the name.
ROLE = re.compile(r" \((?:music|on screen)\)$")
SIDES = {"kpop": "K-Pop", "pop": "Pop", "anime": "Anime", "bollywood": "Bollywood"}
INJECT = (
    b'  <link rel="stylesheet" href="/_companion/companion.css">\n'
    b'  <script type="module" src="/_companion/companion.js"></script>\n</head>'
)
# What the build adds to a page for installing the public site and using it offline. Here it would only ask for that worker.
PUBLIC_ONLY = re.compile(rb'[ \t]*<(?:link rel="manifest"[^>]*|script [^>]*src="[^"]*\bpwa/client\.[^"]*"[^>]*></script)>\n?')


def find_site(explicit: str | None = None) -> Path:
    """The folder with the game: the clone this file is in, or the copy inside an installed package."""
    here = Path(__file__).resolve().parent
    for root in [Path(explicit)] if explicit else [here.parents[1], here / "site"]:
        if (root / "site-files.json").is_file() and (root / "index.html").is_file():
            return root.resolve()
    raise FileNotFoundError("Could not find the game files. From a release, unpack the site zip and the companion zip into the same folder. "
                            "Otherwise pass --site with the bias-roulette folder.")


class Site:
    def __init__(self, root: Path):
        self.root = root
        self.public = tuple(json.loads((root / "site-files.json").read_text(encoding="utf-8")))
        self.songs = self._catalogue()
        self.exports = self._exports()

    def _allowed(self, rel: str) -> bool:
        return any(rel == entry or (entry.endswith("/") and rel.startswith(entry)) for entry in self.public)

    def read(self, path: str) -> tuple[str, bytes] | None:
        """(content type, body) for a URL path, or None when it is not a published file."""
        rel = path.lstrip("/")
        if not rel or rel.endswith("/"):
            rel += "index.html"
        if not PLAIN.fullmatch(rel) or not self._allowed(rel):
            return None
        try:
            file = (self.root / rel).resolve(strict=True)
            real = file.relative_to(self.root).as_posix()
        except (OSError, ValueError):
            return None
        if real in NEVER or not self._allowed(real) or not file.is_file() or file.suffix not in TYPES:
            return None
        body = file.read_bytes()
        if file.suffix == ".html":
            body = PUBLIC_ONLY.sub(b"", body).replace(b"</head>", INJECT, 1)
        return TYPES[file.suffix], body

    def scripts(self) -> dict[str, str]:
        """The text of every published script, by its path in the game."""
        files = (file for entry in self.public for file in ((self.root / entry).rglob("*.js") if entry.endswith("/") else [self.root / entry]))
        return {file.relative_to(self.root).as_posix(): file.read_text(encoding="utf-8") for file in files if file.suffix == ".js" and file.is_file()}

    def _exports(self) -> bool:
        """Can a visitor of the public site get a progress file? progress.js alone gives none: a page must call it."""
        scripts = self.scripts()
        return PROGRESS in scripts and any(re.search(r"\bexportAll\b", text) for name, text in scripts.items() if name != PROGRESS)

    def _catalogue(self) -> dict[str, dict]:
        """Every song of the game by video id, with the names used for tags and file names."""
        songs = {}
        for side, genre in SIDES.items():
            file = self.root / side / "data" / "data.json"
            if not file.is_file():
                continue
            for song in json.loads(file.read_text(encoding="utf-8"))["songs"]:
                songs.setdefault(song["id"], {
                    "video_id": song["id"], "side": side, "genre": genre, "title": song["t"],
                    # Films do not always name their singers. Without any name the file would get the one of the upload's channel.
                    "artist": ", ".join(song.get("singers") or []) or ROLE.sub("", song.get("by") or "") or song.get("composer") or ", ".join(song.get("stars") or []),
                    "album": song.get("film") or song.get("show") or "",
                    "year": str(song.get("year") or ""),
                })
        return songs
