"""The local web server: the game, and a small JSON API under /_companion/."""

from __future__ import annotations

import errno
import json
import os
import re
import secrets
import socket
import sqlite3
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import __version__, desktop
from .guard import Guard
from .jobs import BadRequest, Queue, trouble
from .names import is_video_id
from .sitefiles import TYPES, Site
from .toolcheck import check

WEB = Path(__file__).resolve().parent / "web"
WEB_FILES = {file.name for file in WEB.iterdir() if file.suffix in (".js", ".css")}
MAX_BODY = 2 * 1024 * 1024
MAX_SONGS = 100_000  # more than the game has, so the whole Collection fits in one request
PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Bias Roulette</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;box-sizing:border-box;
background:#0c0c10;color:#fbfafc;font:18px/1.5 system-ui,sans-serif}main{max-width:34rem}h1{font-size:1.6rem;margin:0 0 .5rem}code{color:#c3fa67}</style>
"""
CLOSED = PAGE + """<main><h1>This link is an old one</h1><p>Open the link that the companion printed in its window. It changes each time you run
<code>bias-companion serve</code>, so that no other page can use the companion.</p></main></html>"""
# What the link printed at launch opens: it leaves the proof where the page finds it (web/parts.js), and goes on to the game.
OPENING = PAGE + """<main hidden><h1>This browser keeps nothing for this page</h1><p>The companion needs that to know you again. Allow
<code>localhost</code> to save data in the browser's settings, then open the link again.</p></main>
<script nonce="{nonce}">try { localStorage.setItem("bias-roulette.companion.session", "{session}"); location.replace("/"); }
catch { document.querySelector("main").hidden = false; }</script></html>"""

NO_ACCESS = "This page has no access. Open the link that the companion printed."


class _Second(ThreadingHTTPServer):
    """The same port on ::1. A browser may ask there first for "localhost", so nobody else may answer."""
    daemon_threads = True
    address_family = socket.AF_INET6
    allow_reuse_address = os.name != "nt"

    def __init__(self, first: Companion):
        self.first = first
        super().__init__(("::1", first.server_address[1]), Handler)

    def __getattr__(self, name):
        return getattr(self.__dict__["first"], name)

    def server_bind(self):
        _own_port(self.socket)
        self.socket.bind(self.server_address)
        self.server_address = self.socket.getsockname()

    def handle_error(self, request, client_address):
        self.first.handle_error(request, client_address)


def _own_port(sock: socket.socket) -> None:
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)


class Companion(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, "reuse" would let another program listen on the same port and answer in our place.
    allow_reuse_address = os.name != "nt"

    def __init__(self, port: int, site: Site, queue: Queue, tools: dict):
        self.site, self.queue, self.tools = site, queue, tools
        self.second = None
        super().__init__(("127.0.0.1", port), Handler)
        self.guard = Guard(self.server_address[1])
        try:
            self.second = _Second(self)
        except OSError as error:
            if error.errno in (errno.EADDRINUSE, errno.EACCES):
                super().server_close()
                raise
            # Otherwise this computer has no IPv6, and then nobody can answer there either.
        if self.second:
            threading.Thread(target=self.second.serve_forever, daemon=True).start()

    def server_bind(self):
        _own_port(self.socket)
        super().server_bind()

    def server_close(self):
        if self.second:
            self.second.shutdown()
            self.second.server_close()
        super().server_close()

    def ready(self) -> None:
        """Refuse new songs while a program they need is missing, and say which."""
        if any(problem["blocking"] for problem in self.tools["problems"]):
            self.tools = check()
            for problem in self.tools["problems"]:
                if problem["blocking"]:
                    raise BadRequest(f"{problem['text']} {problem['fix']} Then start the companion again.")

    def handle_error(self, request, client_address):
        if not isinstance(sys.exception(), ConnectionError):  # a closed page is not an error
            super().handle_error(request, client_address)

    @property
    def link(self) -> str:
        return f"http://{self.guard.host}/?key={self.guard.key}"


def show_song(path: Path | None) -> dict:
    """The file manager opens with a saved song selected. Never with a folder: on a Mac an app is one, and it would start."""
    if not path or not path.is_file():
        raise BadRequest("The file is no longer there. It was moved, renamed or deleted.")
    return _show(path, path.parent)


def show_folder(library: Path) -> dict:
    if not library.is_dir():
        raise BadRequest("The folder is no longer there. It was moved, renamed or deleted.")
    return _show(library, library)


def _show(path: Path, folder: Path) -> dict:
    if not desktop.show(path):
        raise BadRequest(f"The folder could not be opened here. It is {folder}")
    return {"shown": path.name}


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
            nonce = secrets.token_urlsafe(16)
            return self._reply(200, TYPES[".html"], OPENING.replace("{nonce}", nonce).replace("{session}", guard.session).encode(), {
                "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": f"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{nonce}'; base-uri 'none'; frame-ancestors 'none'"})
        path = unquote(url.path)
        if path.startswith("/_companion/"):
            name = path.removeprefix("/_companion/")
            if name in WEB_FILES:  # a <script> cannot send a header, and these say nothing about this computer
                return self._reply(200, TYPES[Path(name).suffix], (WEB / name).read_bytes())
            if not guard.session_ok(self.headers):
                return self._refuse(401, NO_ACCESS)
            if not guard.same_site(self.headers):
                return self._refuse(403, "Not from this page.")
            try:
                return self._api_get(name, parse_qs(url.query))
            except sqlite3.Error as error:
                return self._refuse(503, self._why(error))
        if path in ("/kpop", "/pop", "/anime", "/bollywood"):
            return self._reply(301, "text/plain", b"", {"Location": path + "/"})
        found = self.server.site.read(path)
        return self._reply(200, *found) if found else self._reply(404, "text/plain", b"Not found")

    do_HEAD = do_GET

    def _why(self, error: sqlite3.Error) -> str:
        return "The companion is stopping." if self.server.queue.closing else trouble(error)

    def _state(self) -> dict:
        server = self.server
        return {"version": __version__, "library": str(server.queue.library), "tools": server.tools,
                "progress": server.site.exports, **server.queue.overview()}

    def _api_get(self, name: str, query: dict) -> None:
        first = {key: values[0] for key, values in query.items()}
        if name == "state":
            return self._json(200, self._state())
        if name == "song":
            return self._json(200, {"jobs": self.server.queue.of_video(first.get("id", ""))})
        if name == "history":
            skip, limit = (int(value) if re.fullmatch(r"[0-9]{1,8}", value := first.get(name, "")) else default for name, default in (("skip", 0), ("limit", 50)))
            try:
                return self._json(200, self.server.queue.history(first.get("search", "")[:200], first.get("group", "all"), skip, min(limit, 1000)))
            except BadRequest as error:
                return self._refuse(409, str(error))
        if name == "events" and self.command == "GET":
            return self._events()
        return self._refuse(404, "Not found.")

    def _events(self) -> None:
        """Server-sent events, at most four times a second: everything after a change to the queue,
        and only the running songs, as a "progress" event, while nothing but their progress changes."""
        self.close_connection = True
        self.send_response(200)
        for header, value in {"Content-Type": "text/event-stream", "Cache-Control": "no-store", "Connection": "close",
                              "X-Content-Type-Options": "nosniff"}.items():
            self.send_header(header, value)
        self.end_headers()
        queue, seen, shape = self.server.queue, -1, -1
        try:
            while not queue.closing:
                version = queue.wait(seen, 15)
                if queue.closing:
                    return
                if version == seen:
                    body = ": still here\n\n"
                elif queue.shape != shape:
                    shape = queue.shape
                    body = f"data: {json.dumps(self._state())}\n\n"
                else:
                    body = f"event: progress\ndata: {json.dumps({'jobs': queue.running()})}\n\n"
                seen = version
                self.wfile.write(body.encode())
                self.wfile.flush()
                time.sleep(0.25)
        except (OSError, sqlite3.Error):
            pass  # the page was closed (if not, it asks again by itself), or the companion is stopping

    def do_POST(self) -> None:
        # Read first, judge then: closing on an unread body would throw our answer away with it.
        length = self.headers.get("Content-Length", "")
        fits = length.isdigit() and int(length) <= MAX_BODY
        sent = self.rfile.read(int(length)) if fits else b""
        guard = self.server.guard
        if not guard.host_ok(self.headers):
            return self._refuse(421, "Wrong host.")
        if not guard.session_ok(self.headers):
            return self._refuse(401, NO_ACCESS)
        if not guard.write_ok(self.headers):
            return self._refuse(403, "Not from this page.")
        if not fits:
            return self._refuse(413, "The request is too large.")
        try:
            body = json.loads(sent or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._refuse(400, "The request is not valid JSON.")
        try:
            result = self._api_post(urlsplit(self.path).path, body)
        except BadRequest as error:
            return self._refuse(409, str(error))
        except sqlite3.Error as error:
            return self._refuse(503, self._why(error))
        return self._json(200, result) if result is not None else self._refuse(404, "Not found.")

    def _api_post(self, path: str, body: dict):
        queue, songs = self.server.queue, self.server.site.songs
        if path == "/_companion/jobs":
            ids = body.get("ids")
            if not isinstance(ids, list) or not ids or not all(is_video_id(one) for one in ids):
                raise BadRequest("Only songs of this game can be saved from the page.")
            if len(ids) > MAX_SONGS:
                raise BadRequest(f"At most {MAX_SONGS:,} songs can be added at once.")
            # A Collection can hold a song that has left the game since.
            known = [songs[one] for one in ids if one in songs]
            if not known:
                raise BadRequest("Only songs of this game can be saved from the page.")
            self.server.ready()
            return {**queue.add_many(known, body.get("kind", "audio"), body.get("quality", "m4a")), "unknown": len(ids) - len(known)}
        if path == "/_companion/library/show":
            return show_folder(queue.library)
        action = re.fullmatch(r"/_companion/queue/(pause|continue|cancel|retry)", path)
        if action:
            return {"pause": queue.pause_all, "continue": queue.go_on, "cancel": queue.cancel_all, "retry": queue.retry_all}[action[1]]()
        action = re.fullmatch(r"/_companion/jobs/(\d{1,9})/(pause|resume|cancel|retry|forget|move|show)", path)
        if not action:
            return None
        job_id = int(action[1])
        if action[2] == "move":
            return queue.move(job_id, body.get("to"))
        if action[2] == "show":
            return show_song(queue.path(job_id))
        return getattr(queue, action[2])(job_id)
