"""The local web server: the game, and a small JSON API under /_companion/."""

from __future__ import annotations

import json
import os
import re
import socket
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import __version__
from .guard import Guard
from .jobs import BadRequest, Queue
from .names import is_video_id
from .sitefiles import TYPES, Site

WEB = Path(__file__).resolve().parent / "web"
MAX_BODY = 64 * 1024
MAX_SONGS = 200
CLOSED = "<!doctype html><meta charset=utf-8><title>Bias Roulette</title><p>Open the link that the companion printed in its window."


class Companion(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, "reuse" would let another program listen on the same port and answer in our place.
    allow_reuse_address = os.name != "nt"

    def __init__(self, port: int, site: Site, queue: Queue, tools: dict):
        self.site, self.queue, self.tools = site, queue, tools
        super().__init__(("127.0.0.1", port), Handler)
        self.guard = Guard(self.server_address[1])

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def handle_error(self, request, client_address):
        if not isinstance(sys.exception(), ConnectionError):  # a closed page is not an error
            super().handle_error(request, client_address)

    @property
    def link(self) -> str:
        return f"http://{self.guard.host}/?key={self.guard.key}"


class Handler(BaseHTTPRequestHandler):
    server: Companion
    protocol_version = "HTTP/1.1"
    server_version = "BiasCompanion"
    sys_version = ""
    timeout = 60

    def log_message(self, *args):
        pass

    def _reply(self, status: int, kind: str, body: bytes, extra: dict | None = None) -> None:
        self.send_response(status)
        for name, value in {
            "Content-Type": kind, "Content-Length": str(len(body)), "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin",
            "Content-Security-Policy": "frame-ancestors 'none'", "Cross-Origin-Resource-Policy": "same-origin",
            **(extra or {}),
        }.items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, status: int, value) -> None:
        self._reply(status, TYPES[".json"], json.dumps(value).encode())

    def _refuse(self, status: int, message: str) -> None:
        self.close_connection = True  # an unread body must not be taken for the next request
        self._reply(status, TYPES[".json"], json.dumps({"error": message}).encode(), {"Connection": "close"})

    def do_GET(self) -> None:
        guard, url = self.server.guard, urlsplit(self.path)
        if self.headers.get("Host") == guard.number and self.path.startswith("/") and not self.path.startswith("//"):
            return self._reply(302, "text/plain", b"", {"Location": f"http://{guard.host}{self.path}"})
        if not guard.host_ok(self.headers):
            return self._refuse(421, "Wrong host.")
        key = parse_qs(url.query).get("key")
        if key and url.path == "/":
            if not guard.key_ok(key[0]):
                return self._reply(401, TYPES[".html"], CLOSED.encode())
            return self._reply(303, "text/plain", b"", {"Location": "/", "Set-Cookie": guard.cookie_header()})
        if not guard.session_ok(self.headers):
            return self._reply(401, TYPES[".html"], CLOSED.encode())
        path = unquote(url.path)
        if path.startswith("/_companion/"):
            if not guard.same_site(self.headers):
                return self._refuse(403, "Not from this page.")
            return self._api_get(path.removeprefix("/_companion/"))
        if path in ("/kpop", "/pop", "/anime", "/bollywood"):
            return self._reply(301, "text/plain", b"", {"Location": path + "/"})
        found = self.server.site.read(path)
        return self._reply(200, *found) if found else self._reply(404, "text/plain", b"Not found")

    do_HEAD = do_GET

    def _state(self) -> dict:
        return {"version": __version__, "library": str(self.server.queue.library),
                "tools": self.server.tools, "jobs": self.server.queue.list()}

    def _api_get(self, name: str) -> None:
        if name in ("companion.js", "companion.css"):
            return self._reply(200, TYPES[Path(name).suffix], (WEB / name).read_bytes())
        if name == "state":
            return self._json(200, self._state())
        if name == "events" and self.command == "GET":
            return self._events()
        return self._refuse(404, "Not found.")

    def _events(self) -> None:
        """Server-sent events: the whole queue after each change, at most four times a second."""
        self.close_connection = True
        self.send_response(200)
        for header, value in {"Content-Type": "text/event-stream", "Cache-Control": "no-store", "Connection": "close",
                              "X-Content-Type-Options": "nosniff"}.items():
            self.send_header(header, value)
        self.end_headers()
        queue, seen = self.server.queue, -1
        try:
            while not queue.closing:
                version = queue.wait(seen, 15)
                if queue.closing:
                    return
                body = ": still here\n\n" if version == seen else f"data: {json.dumps(self._state())}\n\n"
                seen = version
                self.wfile.write(body.encode())
                self.wfile.flush()
                time.sleep(0.25)
        except OSError:
            pass  # the page was closed

    def do_POST(self) -> None:
        guard = self.server.guard
        if not guard.host_ok(self.headers):
            return self._refuse(421, "Wrong host.")
        if not guard.session_ok(self.headers):
            return self._refuse(401, "Open the link that the companion printed.")
        if not guard.write_ok(self.headers):
            return self._refuse(403, "Not from this page.")
        length = self.headers.get("Content-Length", "")
        if not length.isdigit() or int(length) > MAX_BODY:
            return self._refuse(413, "The request is too large.")
        try:
            body = json.loads(self.rfile.read(int(length)) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._refuse(400, "The request is not valid JSON.")
        try:
            result = self._api_post(urlsplit(self.path).path, body)
        except BadRequest as error:
            return self._refuse(409, str(error))
        return self._json(200, result) if result is not None else self._refuse(404, "Not found.")

    def _api_post(self, path: str, body: dict):
        queue, songs = self.server.queue, self.server.site.songs
        if path == "/_companion/jobs":
            ids = body.get("ids")
            if not isinstance(ids, list) or not 0 < len(ids) <= MAX_SONGS or not all(is_video_id(one) and one in songs for one in ids):
                raise BadRequest("Only songs of this game can be saved from the page.")
            return {"jobs": [queue.add(songs[one], body.get("kind", "audio"), body.get("quality", "m4a")) for one in ids]}
        action = re.fullmatch(r"/_companion/jobs/(\d{1,9})/(pause|resume|cancel|retry)", path)
        return getattr(queue, action[2])(int(action[1])) if action else None
