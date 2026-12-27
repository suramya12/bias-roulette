"""Video ids and file names."""

from __future__ import annotations

import re
import unicodedata
from urllib.parse import parse_qs, urlsplit

_ID = re.compile(r"[A-Za-z0-9_-]{11}")
_RESERVED = re.compile(r"(?i)(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?")
_HOSTS = {"www.youtube.com", "youtube.com", "m.youtube.com", "music.youtube.com"}


def is_video_id(value) -> bool:
    return isinstance(value, str) and _ID.fullmatch(value) is not None


def video_id(text: str) -> str | None:
    """The id in a YouTube link, or the id itself. Any other address gives None."""
    text = text.strip()
    if is_video_id(text):
        return text
    try:
        url = urlsplit(text)
        host = url.hostname or ""
    except ValueError:
        return None
    if url.scheme not in ("http", "https"):
        return None
    found = None
    if host == "youtu.be":
        found = url.path.strip("/")
    elif host in _HOSTS:
        parts = url.path.strip("/").split("/")
        found = parse_qs(url.query).get("v", [""])[0] if parts == ["watch"] else parts[1] if parts[0] in ("shorts", "embed", "live") and len(parts) == 2 else None
    return found if is_video_id(found) else None


def fold(text) -> str:
    """For searching: "Beyoncé" is found by "beyonce"."""
    text = unicodedata.normalize("NFKD", str(text or ""))
    return unicodedata.normalize("NFC", "".join(ch for ch in text if not unicodedata.combining(ch))).casefold()


def safe_name(text: str, limit: int = 120, limit_bytes: int = 200) -> str:
    """A name every desktop file system accepts, with letters of any language kept.

    Windows counts characters and Linux counts bytes (255 at most), where one Korean letter is three.
    """
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"\s*:\s+", " - ", text)
    text = re.sub(r"[/\\|:]", "-", re.sub(r'[<>"?*]', "", text))
    text = "".join(ch for ch in text if unicodedata.category(ch)[0] != "C")
    text = re.sub(r"\s+", " ", text)[:limit].encode()[:limit_bytes].decode(errors="ignore").strip(" .")
    return f"_{text}" if not text or _RESERVED.fullmatch(text) else text
