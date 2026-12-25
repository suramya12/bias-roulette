"""The queue: what to save, in which order, and what became of it.

State changes go to SQLite, so the queue and the history survive a restart. Progress ticks stay in
memory. Each running job is a worker process, so it can be stopped at any point.
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import sqlite3
import subprocess
import sys
import threading
import time
from pathlib import Path

from .names import is_video_id, safe_name
from .worker import AUDIO, HEIGHTS

RETRY_WAITS = (3, 12)  # seconds before the second and the third attempt; then the job has failed
STOP_GRACE = 6
SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id TEXT NOT NULL, side TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, quality TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '', artist TEXT NOT NULL DEFAULT '', album TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '', genre TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued', position REAL NOT NULL,
  path TEXT, bytes INTEGER, error_code TEXT, error TEXT, detail TEXT,
  added_at REAL NOT NULL, finished_at REAL
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, position);
"""
# status: queued, running, paused, done, failed, cancelled
OPEN = ("queued", "running", "paused")
IDLE = {"stage": None, "downloaded": 0, "total": None, "speed": None, "eta": None}


class BadRequest(ValueError):
    """A request the queue refuses, with a message for the user."""


class Busy(RuntimeError):
    """Another companion already works on this library."""


def _lock(file: Path):
    """Hold a lock for as long as this program runs. The system frees it even after a crash."""
    handle = open(file, "a+b")
    try:
        if os.name == "nt":
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        raise Busy(f"Another companion is already saving to {file.parents[1]}. Stop it first, or pass another --library.") from None
    return handle


class Queue:
    def __init__(self, library: Path, workers: int = 2, command: list[str] | None = None):
        self.library = Path(library).resolve()
        self.private = self.library / ".bias-companion"
        self.private.mkdir(parents=True, exist_ok=True)
        self.lock = _lock(self.private / "lock") if workers else None
        self.command = command or [sys.executable, "-m", "bias_companion.worker"]
        self.changed = threading.Condition(threading.RLock())
        self.version = 0
        self.live: dict[int, dict] = {}
        self.wanted: dict[int, str] = {}  # running job -> "paused", "cancelled" or "queued" once it stops
        self.children: dict[int, subprocess.Popen] = {}
        self.closing = False
        self.db = sqlite3.connect(self.private / "library.sqlite3", check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(SCHEMA)
        if workers:
            self.db.execute("UPDATE jobs SET status = 'queued' WHERE status = 'running'")
        self.threads = [threading.Thread(target=self._loop, name=f"save-{n}", daemon=True) for n in range(workers)]
        for thread in self.threads:
            thread.start()

    # ---- reading ----
    def _public(self, row: sqlite3.Row) -> dict:
        job = {key: row[key] for key in row.keys() if key not in ("position", "path")}
        job["file"] = Path(row["path"]).name if row["path"] else None
        return {**job, **self.live.get(row["id"], IDLE)}

    def get(self, job_id: int) -> dict | None:
        with self.changed:
            row = self._row(job_id)
            return row and self._public(row)

    def path(self, job_id: int) -> Path | None:
        with self.changed:
            row = self._row(job_id)
            return Path(row["path"]) if row and row["path"] else None

    def list(self, finished: int = 60) -> list[dict]:
        """Every open job in queue order, then the latest finished ones."""
        with self.changed:
            marks = ",".join("?" * len(OPEN))
            rows = self.db.execute(f"SELECT * FROM jobs WHERE status IN ({marks}) ORDER BY position", OPEN).fetchall()
            rows += self.db.execute(f"SELECT * FROM jobs WHERE status NOT IN ({marks}) ORDER BY finished_at DESC, id DESC LIMIT ?", (*OPEN, finished)).fetchall()
            return [self._public(row) for row in rows]

    def wait(self, version: int, timeout: float) -> int:
        """Block until something changed after `version`, or the timeout. Returns the current version."""
        with self.changed:
            self.changed.wait_for(lambda: self.version != version or self.closing, timeout)
            return self.version

    def _row(self, job_id: int) -> sqlite3.Row | None:
        return self.db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()

    def _touch(self) -> None:
        self.version += 1
        self.changed.notify_all()

    def _set(self, job_id: int, **values) -> None:
        with self.changed:
            columns = ", ".join(f"{name} = ?" for name in values)
            self.db.execute(f"UPDATE jobs SET {columns} WHERE id = ?", (*values.values(), job_id))
            self._touch()

    # ---- commands ----
    def add(self, song: dict, kind: str = "audio", quality: str = "m4a") -> dict:
        """Queue a song. The same song in the same form is never queued or saved twice."""
        if not is_video_id(song.get("video_id")):
            raise BadRequest("That is not a YouTube video id.")
        quality = str(quality)
        if kind not in ("audio", "video") or quality not in (AUDIO if kind == "audio" else map(str, HEIGHTS)):
            raise BadRequest("That format is not offered.")
        with self.changed:
            for row in self.db.execute("SELECT * FROM jobs WHERE video_id = ? AND kind = ? AND quality = ? ORDER BY id DESC",
                                       (song["video_id"], kind, quality)):
                if row["status"] in OPEN or (row["status"] == "done" and row["path"] and Path(row["path"]).is_file()):
                    return {**self._public(row), "already": True}
            values = {name: song.get(name) or "" for name in ("video_id", "side", "title", "artist", "album", "year", "genre")}
            values |= {"kind": kind, "quality": quality, "added_at": time.time(),
                       "position": self.db.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM jobs").fetchone()[0]}
            cursor = self.db.execute(f"INSERT INTO jobs ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})", tuple(values.values()))
            self._touch()
            return self.get(cursor.lastrowid)

    def pause(self, job_id: int) -> dict:
        return self._stop(job_id, "paused", ("queued", "running"))

    def cancel(self, job_id: int) -> dict:
        return self._stop(job_id, "cancelled", OPEN)

    def resume(self, job_id: int) -> dict:
        return self._requeue(job_id, ("paused",))

    def retry(self, job_id: int) -> dict:
        return self._requeue(job_id, ("failed", "cancelled"))

    def _need(self, job_id: int, allowed: tuple[str, ...]) -> sqlite3.Row:
        row = self._row(job_id)
        if not row:
            raise BadRequest("There is no such job.")
        if row["status"] not in allowed:
            raise BadRequest(f"This job is {row['status']}.")
        return row

    def _stop(self, job_id: int, status: str, allowed: tuple[str, ...]) -> dict:
        with self.changed:
            row = self._need(job_id, allowed)
            if row["status"] == "running":
                self.wanted[job_id] = status
                self._ask_to_stop(job_id)
                self.changed.notify_all()
            else:
                self._leave(job_id, status)
            return self.get(job_id)

    def _requeue(self, job_id: int, allowed: tuple[str, ...]) -> dict:
        with self.changed:
            self._need(job_id, allowed)
            self._set(job_id, status="queued", error=None, error_code=None, detail=None, finished_at=None)
            return self.get(job_id)

    def _leave(self, job_id: int, status: str) -> None:
        """Settle a job that is no longer running."""
        self.live.pop(job_id, None)
        self._set(job_id, status=status, finished_at=time.time() if status == "cancelled" else None)
        if status == "cancelled":
            shutil.rmtree(self._folder(job_id), ignore_errors=True)

    # ---- running ----
    def _folder(self, job_id: int) -> Path:
        return self.private / "partial" / str(job_id)

    def _loop(self) -> None:
        while True:
            with self.changed:
                row = None
                while not self.closing:
                    row = self.db.execute("SELECT * FROM jobs WHERE status = 'queued' ORDER BY position LIMIT 1").fetchone()
                    if row:
                        break
                    self.changed.wait()
                if self.closing:
                    return
                self.live[row["id"]] = {**IDLE, "stage": "checking"}
                self._set(row["id"], status="running")
            try:
                self._run(dict(row))
            except Exception as error:  # a broken job must not take the queue down
                self._fail(row["id"], {"code": "unknown", "message": "The download failed.", "detail": repr(error)})

    def _run(self, job: dict) -> None:
        for attempt in range(len(RETRY_WAITS) + 1):
            result = self._attempt(job)
            with self.changed:
                wanted = self.wanted.pop(job["id"], None)
                if wanted and result["type"] != "done":
                    self._leave(job["id"], wanted)
                    return
            if result["type"] == "done":
                self._finish(job, result)
                return
            if not result.get("retry") or attempt == len(RETRY_WAITS):
                self._fail(job["id"], result)
                return
            with self.changed:
                self.live[job["id"]] = {**IDLE, "stage": "waiting"}
                self._touch()
                self.changed.wait_for(lambda: job["id"] in self.wanted, RETRY_WAITS[attempt])

    def _attempt(self, job: dict) -> dict:
        """Run the worker once and return its last word."""
        folder = self._folder(job["id"])
        folder.mkdir(parents=True, exist_ok=True)
        env = {**os.environ, "PYTHONPATH": os.pathsep.join(filter(None, [str(Path(__file__).resolve().parents[1]), os.environ.get("PYTHONPATH")]))}
        extra = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {"start_new_session": True}
        with self.changed:
            if job["id"] in self.wanted:
                return {"type": "stopped"}
            child = subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     text=True, encoding="utf-8", env=env, **extra)
            self.children[job["id"]] = child
            child.stdin.write(json.dumps({**job, "folder": str(folder)}) + "\n")
            child.stdin.flush()
        last = {"type": "error", "code": "crash", "message": "The download stopped unexpectedly.", "detail": "", "retry": True}
        try:
            for line in child.stdout:
                event = json.loads(line)
                if event["type"] in ("stage", "progress"):
                    with self.changed:
                        live = self.live.setdefault(job["id"], dict(IDLE))
                        live.update({key: value for key, value in event.items() if key != "type"})
                        self._touch()
                else:
                    last = event
            child.wait()
        finally:
            with self.changed:
                self.children.pop(job["id"], None)
            child.stdin.close()
            child.stdout.close()
        return last

    def _ask_to_stop(self, job_id: int) -> None:
        child = self.children.get(job_id)
        if not child:
            return
        try:
            child.stdin.write("stop\n")
            child.stdin.flush()
        except (OSError, ValueError):
            pass
        timer = threading.Timer(STOP_GRACE, self._kill, [child])
        timer.daemon = True
        timer.start()

    @staticmethod
    def _kill(child: subprocess.Popen) -> None:
        """End a worker that did not stop when asked, together with any ffmpeg it started."""
        if child.poll() is not None:
            return
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass

    def _finish(self, job: dict, result: dict) -> None:
        source = Path(result["path"])
        artist, title = job["artist"] or result["artist"], job["title"] or result["title"]
        shelf = self.library / safe_name(job["genre"] or "Other")
        shelf.mkdir(exist_ok=True)
        stem = safe_name(" - ".join(filter(None, [artist, title])))
        target = shelf / f"{stem}{source.suffix}"
        if target.exists():
            target = shelf / f"{stem} [{job['video_id']}]{source.suffix}"
        os.replace(source, target)
        shutil.rmtree(self._folder(job["id"]), ignore_errors=True)
        with self.changed:
            self.live.pop(job["id"], None)
            self._set(job["id"], status="done", path=str(target), bytes=target.stat().st_size, artist=artist, title=title,
                      error=None, error_code=None, detail=None, finished_at=time.time())

    def _fail(self, job_id: int, result: dict) -> None:
        with self.changed:
            self.live.pop(job_id, None)
            self._set(job_id, status="failed", error=result["message"], error_code=result["code"], detail=result.get("detail"), finished_at=time.time())

    def close(self) -> None:
        """Stop everything. Running jobs go back in the queue and continue at the next start."""
        with self.changed:
            self.closing = True
            for job_id in list(self.children):
                self.wanted.setdefault(job_id, "queued")
                self._ask_to_stop(job_id)
            self.changed.notify_all()
        for thread in self.threads:
            thread.join(STOP_GRACE + 4)
        with self.changed:
            self.db.close()
        if self.lock:
            self.lock.close()
