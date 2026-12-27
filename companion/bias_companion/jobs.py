"""The queue: what to save, in which order, and what became of it.

State changes go to SQLite, so the queue and the history survive a restart. Progress ticks stay in
memory. Each running job is a worker process, so it can be stopped at any point.

Threads: one per save slot takes the next song and sees it through. One more looks ahead: while the
slots are busy it lets YouTube be asked about the next songs, which takes 6 to 10 seconds each. The
answer waits in the job's folder, so those songs start at once.

When going on would only make things worse (YouTube limits this connection, the drive is full, song
after song fails, the list of songs cannot be written) the queue goes on hold and says why. A song that
is being downloaded ends as it can; every other one goes back in line, and all stay queued until the
user continues.
"""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import subprocess
import threading
import time
from contextlib import contextmanager
from pathlib import Path

from . import children, space
from .names import fold, is_video_id, safe_name
from .worker import AUDIO, HEIGHTS, checked, explain

RETRY_WAITS = (3, 12)  # seconds before the second and the third attempt; then the job has failed
# yt-dlp measured about 300 videos an hour before YouTube refuses a visitor who is not signed in
# (https://github.com/yt-dlp/yt-dlp/wiki/Extractors). A burst of 20, then one every 14 seconds, stays below that.
PACE, BURST = 14, 20
STRIKES = 3    # songs in a row that fail for a reason that will hit the next one too
AHEAD = 2      # songs checked before their turn
SHOWN = 200    # open jobs handed to the page; the rest is only counted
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
CREATE INDEX IF NOT EXISTS jobs_video ON jobs(video_id);
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
"""
# status: queued, running, paused, done, failed, cancelled
OPEN = ("queued", "running", "paused")
GROUPS = {"saved": "status = 'done'", "unsaved": "status IN ('failed', 'cancelled')", "all": "status IN ('done', 'failed', 'cancelled')"}
IS_OPEN = "status IN ('queued', 'running', 'paused')"
IDLE = {"stage": None, "downloaded": 0, "total": None, "speed": None, "eta": None}
PAUSED = {"code": "paused", "message": "The queue is paused."}
HOLDS = ("limit", "bot-check", "space")   # the job goes back in the queue, and the queue stops
REPEATS = ("network", "refused", "crash")  # these count as strikes
# YouTube's own limits outlive a restart, for as long as their message says: asking sooner makes them last longer.
KEPT = {"limit": 3600, "bot-check": 3 * 3600}
BUSY = 5          # seconds to wait for another program that holds the list of songs
STORE_AGAIN = 3   # seconds between attempts to store how a song ended, after that failed
STOPPED = {"type": "stopped"}


class BadRequest(ValueError):
    """A request the queue refuses, with a message for the user."""


class Busy(RuntimeError):
    """Another companion already works on this library."""


def trouble(error: sqlite3.Error, again: str = "try again") -> str:
    """What the user reads when the list of songs (the SQLite file) cannot be used."""
    text = str(error)
    if "locked" in text or "busy" in text:
        return f"Another program holds the companion's list of songs. Close that program, then {again}."
    if "full" in text:
        return f"The drive is full, so the companion cannot write to its list of songs. Free some space, then {again}."
    return f"The companion cannot use its list of songs, the file library.sqlite3 in the folder .bias-companion ({text}). Check that folder, then {again}."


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
    """`workers` songs are saved at the same time; 0 only looks. With `own_only`, just the songs
    added through this object are saved, and whatever else waits in the library is left alone."""

    def __init__(self, library: Path, workers: int = 2, command: list[str] | None = None, own_only: bool = False):
        self.library = Path(library).expanduser().resolve()
        self.private = self.library / ".bias-companion"
        self.private.mkdir(parents=True, exist_ok=True)
        self.lock = _lock(self.private / "lock") if workers else None
        self.command = command
        self.slots = workers
        self.own: set[int] | None = set() if own_only else None
        self.changed = threading.Condition(threading.RLock())
        self.version = 0  # counts every change
        self.shape = 0    # counts changes other than progress
        self.live: dict[int, dict] = {}
        self.wanted: dict[int, str] = {}  # running job -> "paused", "cancelled" or "queued" once it stops
        self.children: dict[int, subprocess.Popen] = {}
        self.checking: set[int] = set()   # jobs being looked at ahead of their turn
        self.early: dict[int, dict] = {}  # what that look found, when it was an error
        self.looked: set[int] = set()     # jobs that had their look
        self.hold: dict | None = None
        self.strikes: set[int] = set()  # the songs that failed that way since one was saved
        self.paced = 0.0
        self.closing = False
        self.db = sqlite3.connect(self.private / "library.sqlite3", timeout=BUSY, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.create_function("fold", 1, fold, deterministic=True)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.executescript(SCHEMA)
        if workers:
            self.db.execute("UPDATE jobs SET status = 'queued' WHERE status = 'running'")
            self._sweep()
        if not own_only:  # songs named on the command line are asked for now, whatever holds the game's queue
            self.hold = self._kept_hold()
        self.threads = [threading.Thread(target=self._loop, name=f"save-{n}", daemon=True) for n in range(workers)]
        if workers:
            self.threads.append(threading.Thread(target=self._look_ahead, name="look-ahead", daemon=True))
        for thread in self.threads:
            thread.start()

    def _kept_hold(self) -> dict | None:
        """The hold that was on when the companion was closed."""
        kept = dict(self.db.execute("SELECT name, value FROM settings").fetchall())
        try:
            hold = json.loads(kept["hold"])
            if time.time() - hold["since"] < KEPT[hold["code"]]:
                return hold
        except (KeyError, TypeError, ValueError):
            pass
        return dict(PAUSED) if "paused" in kept else None

    def _sweep(self) -> None:
        """Remove half-finished data that no song can go on with. Only our own folders, which have a job's number as their name."""
        partial = self.private / "partial"
        kept = {str(row["id"]) for row in self.db.execute("SELECT id FROM jobs WHERE status IN ('queued', 'paused', 'failed')")}
        for folder in partial.iterdir() if partial.is_dir() else ():
            if folder.name.isdecimal() and folder.name not in kept:
                shutil.rmtree(folder, ignore_errors=True)

    # ---- reading ----
    def _public(self, row: sqlite3.Row) -> dict:
        job = {key: row[key] for key in row.keys() if key not in ("position", "path")}
        job["file"] = Path(row["path"]).name if row["path"] else None
        job["missing"] = row["status"] == "done" and not self._file_there(row)
        return {**job, **self.live.get(row["id"], IDLE)}

    @staticmethod
    def _file_there(row: sqlite3.Row) -> bool:
        return bool(row["path"]) and Path(row["path"]).is_file()

    def _row(self, job_id: int) -> sqlite3.Row | None:
        return self.db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()

    def _count(self, where: str) -> int:
        return self.db.execute(f"SELECT COUNT(*) FROM jobs WHERE {where}").fetchone()[0]

    def get(self, job_id: int) -> dict | None:
        with self.changed:
            row = self._row(job_id)
            return row and self._public(row)

    def path(self, job_id: int) -> Path | None:
        with self.changed:
            row = self._row(job_id)
            return Path(row["path"]) if row and row["path"] else None

    def list(self, finished: int = 60, open_limit: int = -1) -> list[dict]:
        """The open jobs, running ones first and then in queue order; after them the latest finished ones."""
        with self.changed:
            rows = self.db.execute(f"SELECT * FROM jobs WHERE {IS_OPEN} ORDER BY status != 'running', position LIMIT ?", (open_limit,)).fetchall()
            rows += self.db.execute(f"SELECT * FROM jobs WHERE {GROUPS['all']} ORDER BY finished_at DESC, id DESC LIMIT ?", (finished,)).fetchall()
            return [self._public(row) for row in rows]

    def running(self) -> list[dict]:
        with self.changed:
            return [self._public(row) for row in self.db.execute("SELECT * FROM jobs WHERE status = 'running' ORDER BY position")]

    def of_video(self, video_id: str) -> list[dict]:
        with self.changed:
            return [self._public(row) for row in self.db.execute("SELECT * FROM jobs WHERE video_id = ? ORDER BY id DESC", (video_id,))]

    def history(self, search: str = "", group: str = "all", skip: int = 0, limit: int = 50) -> dict:
        """Finished jobs, newest first, whose names hold every word of `search`. Accents and case do not matter."""
        if group not in GROUPS:
            raise BadRequest("There is no such list.")
        words = fold(search).split()[:8]
        where = " AND ".join([GROUPS[group], *["instr(fold(title || ' ' || artist || ' ' || album || ' ' || genre || ' ' || year || ' ' || video_id), ?) > 0"] * len(words)])
        with self.changed:
            rows = self.db.execute(f"SELECT * FROM jobs WHERE {where} ORDER BY finished_at DESC, id DESC LIMIT ? OFFSET ?", (*words, limit + 1, skip)).fetchall()
            return {"jobs": [self._public(row) for row in rows[:limit]], "more": len(rows) > limit}

    def overview(self) -> dict:
        """Everything the page shows apart from the history."""
        with self.changed:
            counts = dict(self.db.execute("SELECT status, COUNT(*) FROM jobs GROUP BY status").fetchall())
            return {
                "hold": self.hold,
                "jobs": self.list(20, SHOWN),
                "open": sum(counts.get(status, 0) for status in OPEN),
                "saved": counts.get("done", 0),
                "unsaved": counts.get("failed", 0) + counts.get("cancelled", 0),
                "failed": counts.get("failed", 0),
                "batch": self._batch(),
                "sizes": {f"{kind}:{quality}": round(count) for (kind, quality), count in self._sizes().items()},
                "free": space.free(self.library),
            }

    def _batch(self) -> dict:
        """How the songs ended that were queued since the queue was last empty: "Saving 5 of 12" counts these."""
        row = self.db.execute("SELECT value FROM settings WHERE name = 'batch'").fetchone()
        since = float(row["value"]) if row else None
        ended = dict(self.db.execute("SELECT status, COUNT(*) FROM jobs WHERE status IN ('done', 'failed') AND finished_at > ? GROUP BY status", (since,)).fetchall())
        return {"since": since, "saved": ended.get("done", 0), "failed": ended.get("failed", 0)}

    def _queueing(self) -> None:
        """Call before a song joins the queue: in an empty one it starts a new batch."""
        if not self._count(IS_OPEN):
            self.db.execute("INSERT OR REPLACE INTO settings VALUES ('batch', ?)", (repr(time.time()),))

    def _sizes(self) -> dict[tuple[str, str], float]:
        """How large one song gets, by form: the average of what was saved here, or a typical value."""
        rows = self.db.execute("SELECT kind, quality, AVG(bytes) FROM jobs WHERE status = 'done' GROUP BY kind, quality HAVING COUNT(*) >= 3")
        return {**space.TYPICAL, **{(row[0], row[1]): row[2] for row in rows}}

    def wait(self, version: int, timeout: float) -> int:
        """Block until something changed after `version`, or the timeout. Returns the current version."""
        with self.changed:
            self.changed.wait_for(lambda: self.version != version or self.closing, timeout)
            return self.version

    # ---- writing ----
    def _touch(self, progress: bool = False) -> None:
        self.version += 1
        if not progress:
            self.shape += 1
        self.changed.notify_all()

    def _set(self, job_id: int, **values) -> None:
        with self.changed:
            columns = ", ".join(f"{name} = ?" for name in values)
            self.db.execute(f"UPDATE jobs SET {columns} WHERE id = ?", (*values.values(), job_id))
            self._touch()

    @contextmanager
    def _together(self):
        """Many changes in one transaction: all or none. Inside another one, they join it."""
        with self.changed:
            if self.db.in_transaction:
                yield
                return
            self.db.execute("BEGIN IMMEDIATE")  # a list that cannot be written says so before anything is done
            try:
                yield
                self.db.execute("COMMIT")
            except BaseException:
                if self.db.in_transaction:  # SQLite may have ended it already, for example on a full drive
                    self.db.execute("ROLLBACK")
                raise

    # ---- commands ----
    def add(self, song: dict, kind: str = "audio", quality: str = "m4a") -> dict:
        """Queue a song. The same song in the same form is never queued or saved twice."""
        return self.add_many([song], kind, quality)["jobs"][0]

    def add_many(self, songs: list[dict], kind: str = "audio", quality: str = "m4a") -> dict:
        """Queue songs in this order. Says how many are new, and returns the first twenty."""
        quality = str(quality)
        if not songs or not all(is_video_id(song.get("video_id")) for song in songs):
            raise BadRequest("That is not a YouTube video id.")
        if kind not in ("audio", "video") or quality not in (AUDIO if kind == "audio" else map(str, HEIGHTS)):
            raise BadRequest("That format is not offered.")
        answers, added, replaced = [], [], []
        with self.changed:
            known: dict[str, sqlite3.Row] = {}
            for song in {song["video_id"]: song for song in songs}.values():
                rows = self.db.execute("SELECT * FROM jobs WHERE video_id = ? AND kind = ? AND quality = ? ORDER BY id DESC", (song["video_id"], kind, quality)).fetchall()
                there = next((row for row in rows if row["status"] in OPEN or row["status"] == "done" and self._file_there(row)), None)
                if there:
                    known[song["video_id"]] = there
                else:
                    added.append(song)
                    replaced += [row["id"] for row in rows]
            self._need_room(len(added), kind, quality)
            with self._together():
                if added:
                    self._queueing()
                position = self.db.execute("SELECT COALESCE(MAX(position), 0) FROM jobs").fetchone()[0]
                for song in {song["video_id"]: song for song in songs}.values():
                    row = known.get(song["video_id"])
                    if row:
                        job_id = row["id"]
                    else:
                        # An older entry that did not lead to a file, or whose file is gone, gives way to the new one.
                        self.db.execute(f"DELETE FROM jobs WHERE video_id = ? AND kind = ? AND quality = ? AND {GROUPS['all']}", (song["video_id"], kind, quality))
                        position += 1
                        values = {name: song.get(name) or "" for name in ("video_id", "side", "title", "artist", "album", "year", "genre")}
                        values |= {"kind": kind, "quality": quality, "added_at": time.time(), "position": position}
                        job_id = self.db.execute(f"INSERT INTO jobs ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})", tuple(values.values())).lastrowid
                    if self.own is not None:
                        self.own.add(job_id)
                    if len(answers) < 20:
                        answers.append((job_id, bool(row)))
            for job_id in replaced:
                shutil.rmtree(self._folder(job_id), ignore_errors=True)
            self._touch()
            return {"added": len(added), "already": len(known),
                    "jobs": [{**self.get(job_id), **({"already": True} if already else {})} for job_id, already in answers]}

    def _need_room(self, count: int, kind: str, quality: str) -> None:
        if not count:
            return
        sizes = self._sizes()
        waiting = self.db.execute(f"SELECT kind, quality, COUNT(*) FROM jobs WHERE {IS_OPEN} GROUP BY kind, quality").fetchall()
        need = count * sizes[kind, quality] + sum(row[2] * sizes[row[0], row[1]] for row in waiting)
        free = space.free(self.library)
        if need + space.RESERVE > free:
            songs = "This song needs" if count == 1 else f"These {count} songs need"
            queued = " with what is already queued" if waiting else ""
            raise BadRequest(f"{songs} about {space.size(need)}{queued}, and only {space.size(free)} is free. {space.KEPT} Free some space, or pick a smaller format.")

    def pause(self, job_id: int) -> dict:
        return self._stop(job_id, "paused", ("queued", "running"))

    def cancel(self, job_id: int) -> dict:
        return self._stop(job_id, "cancelled", OPEN)

    def resume(self, job_id: int) -> dict:
        return self._requeue(job_id, ("paused",))

    def retry(self, job_id: int) -> dict:
        """Try a job again that ended without a file, or whose file is gone."""
        with self.changed:
            row = self._need(job_id, ("failed", "cancelled", "done"))
            if row["status"] == "done" and self._file_there(row):
                raise BadRequest("This song is already saved.")
            last = self.db.execute("SELECT MAX(position) FROM jobs").fetchone()[0]
            with self._together():
                self._set(job_id, path=None, bytes=None, position=last + 1)
                return self._requeue(job_id, ("failed", "cancelled", "done"))

    def forget(self, job_id: int) -> dict:
        """Take an entry without a file out of the history."""
        with self.changed:
            row = self._need(job_id, ("failed", "cancelled", "done"))
            if self._file_there(row):
                raise BadRequest("This song is saved. Delete its file first.")
            self.db.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
            shutil.rmtree(self._folder(job_id), ignore_errors=True)
            self._touch()
            return {"id": job_id}

    def move(self, job_id: int, to: str) -> dict:
        """Change a job's place among those that wait: first, up, down or last."""
        with self.changed:
            self._need(job_id, ("queued", "paused"))
            order = self.db.execute("SELECT id, position FROM jobs WHERE status IN ('queued', 'paused') ORDER BY position").fetchall()
            at = next(index for index, row in enumerate(order) if row["id"] == job_id)
            if to == "first":
                self._set(job_id, position=order[0]["position"] - 1 if at else order[0]["position"])
            elif to == "last":
                self._set(job_id, position=order[-1]["position"] + 1)
            elif to in ("up", "down"):
                other = at + (1 if to == "down" else -1)
                if 0 <= other < len(order):
                    with self._together():
                        self._set(job_id, position=order[other]["position"])
                        self._set(order[other]["id"], position=order[at]["position"])
            else:
                raise BadRequest("Move it first, up, down or last.")
            return self.get(job_id)

    def pause_all(self) -> dict:
        """Hold the queue. What is being saved stops, keeps its data and stays at the front."""
        with self.changed:
            self._hold(dict(PAUSED))
            for row in self.db.execute("SELECT id FROM jobs WHERE status = 'running'").fetchall():
                self.wanted.setdefault(row["id"], "queued")
                self._ask_to_stop(row["id"])
            self.db.execute("INSERT OR REPLACE INTO settings VALUES ('paused', '1')")  # last: everything stops even if this fails
            return {"hold": self.hold}

    def go_on(self) -> dict:
        """Take the queue off hold."""
        with self.changed:
            with self._together():  # when the list still cannot be written, this fails and the hold stays
                self.db.execute("DELETE FROM settings WHERE name IN ('paused', 'hold')")
            self.db.execute(f"PRAGMA busy_timeout = {int(BUSY * 1000)}")
            self.hold = None
            self.strikes.clear()
            self.looked.clear()
            self._touch()
            return {"hold": None}

    def cancel_all(self) -> dict:
        with self.changed:
            ids = [row["id"] for row in self.db.execute(f"SELECT id FROM jobs WHERE {IS_OPEN}")]
            with self._together():
                for job_id in ids:
                    self.cancel(job_id)
            return {"cancelled": len(ids)}

    def retry_all(self) -> dict:
        """Try every failed job again, in the order they were first queued."""
        with self.changed:
            ids = [row["id"] for row in self.db.execute("SELECT id FROM jobs WHERE status = 'failed' ORDER BY position")]
            with self._together():
                for job_id in ids:
                    self.retry(job_id)
            return {"queued": len(ids)}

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
            self._ask_to_stop(job_id)
            if row["status"] == "running":
                self.wanted[job_id] = status
                self.changed.notify_all()
            else:
                self._leave(job_id, status)
            return self.get(job_id)

    def _requeue(self, job_id: int, allowed: tuple[str, ...]) -> dict:
        with self.changed:
            self._need(job_id, allowed)
            self.looked.discard(job_id)
            self.early.pop(job_id, None)
            if self.own is not None:
                self.own.add(job_id)
            self._queueing()
            self._set(job_id, status="queued", error=None, error_code=None, detail=None, finished_at=None)
            return self.get(job_id)

    def _leave(self, job_id: int, status: str) -> None:
        """Settle a job that is no longer running."""
        self._set(job_id, status=status, finished_at=time.time() if status == "cancelled" else None)
        self.live.pop(job_id, None)
        if status == "cancelled":
            shutil.rmtree(self._folder(job_id), ignore_errors=True)

    def _hold(self, reason: dict) -> None:
        """Stop taking songs. YouTube's own limits outrank the user's pause, and that outranks the rest."""
        kept = reason["code"] in KEPT
        if kept or not self.hold or reason["code"] == "paused" and self.hold["code"] not in KEPT:
            self.hold = {**reason, "since": time.time()} if kept else reason
            self._touch()
        if kept:
            self.db.execute("INSERT OR REPLACE INTO settings VALUES ('hold', ?)", (json.dumps(self.hold),))

    def _unusable(self, error: sqlite3.Error) -> None:
        """The list of songs cannot be read or written: hold the queue, and say why."""
        with self.changed:
            if not self.closing:
                self._hold({"code": "database", "message": trouble(error, "continue")})
                self.db.execute("PRAGMA busy_timeout = 0")  # until the user continues, no click waits for it again

    # ---- running ----
    def _folder(self, job_id: int) -> Path:
        return self.private / "partial" / str(job_id)

    def _waiting(self, limit: int) -> list[sqlite3.Row]:
        """The next jobs in line, or none while the queue is on hold."""
        if self.closing or self.hold:
            return []
        rows = self.db.execute("SELECT * FROM jobs WHERE status = 'queued' ORDER BY position" + (f" LIMIT {limit}" if self.own is None else ""))
        return [row for row in rows if self.own is None or row["id"] in self.own][:limit]

    def _loop(self) -> None:
        """One save slot. It must outlive every error, or the songs behind it would wait for ever."""
        while not self.closing:
            try:
                job = self._take()
            except sqlite3.Error as error:
                self._unusable(error)
                continue
            if job:
                self._settle(job, self._run(job))

    def _take(self) -> dict | None:
        """Wait for the next song and mark it as running. None when the companion stops."""
        with self.changed:
            rows = self.changed.wait_for(lambda: self.closing or self._waiting(1))
            if self.closing:
                return None
            job = dict(rows[0])
            self._set(job["id"], status="running")
            self.live[job["id"]] = {**IDLE, "stage": "starting" if checked(self._folder(job["id"])) else "checking"}
            return job

    def _run(self, job: dict) -> dict:
        """Work on a song until there is nothing more to try, and return how it ended."""
        for attempt in range(len(RETRY_WAITS) + 1):
            result = self._attempt(job)
            with self.changed:
                if not result.get("retry") or attempt == len(RETRY_WAITS) or job["id"] in self.wanted:
                    break
                self.live[job["id"]] = {**IDLE, "stage": "waiting"}
                self._touch()
                self.changed.wait_for(lambda: job["id"] in self.wanted or self.hold, RETRY_WAITS[attempt])
                if self.hold:
                    return STOPPED
        return result

    def _settle(self, job: dict, result: dict) -> None:
        """Store how a song ended. While the list of songs cannot be written, the queue is on hold and this
        slot tries again every few seconds, so a finished song is neither lost nor saved twice."""
        late = False
        with self.changed:
            while True:
                asked = self.wanted.get(job["id"])
                status = asked or ("queued" if result["type"] == "stopped" else None)
                try:
                    # A file that is ready is kept, unless the user cancelled it while it could not be stored.
                    if status and (result["type"] != "done" or late and status == "cancelled"):
                        self._leave(job["id"], status)
                    elif result["type"] == "done":
                        self._finish(job, result)
                    else:
                        self._fail(job["id"], result)
                    self.wanted.pop(job["id"], None)
                    return
                except sqlite3.Error as error:
                    if self.closing:
                        return  # the next start puts it back in the queue
                    self._unusable(error)
                    self.live[job["id"]] = {**IDLE, "stage": "storing"}
                    self._touch()
                    late = True
                    self.changed.wait_for(lambda: self.closing or self.wanted.get(job["id"]) != asked, STORE_AGAIN)
                except Exception as error:  # the file could not be moved to its place
                    result = explain(str(error) or repr(error))

    def _attempt(self, job: dict) -> dict:
        """Run the worker once and return its last word."""
        with self.changed:
            # It may be this song that is being looked at ahead of its turn: use that answer.
            self.changed.wait_for(lambda: job["id"] not in self.checking)
            early = self.early.pop(job["id"], None)
        return early or self._ask(job)

    def _ask(self, job: dict, check: bool = False) -> dict:
        """Start a worker when it is this song's turn. Whatever goes wrong becomes its last word."""
        try:
            return self._talk(job, check) if self._my_turn(job) else STOPPED
        except sqlite3.Error as error:
            self._unusable(error)
            return STOPPED
        except Exception as error:  # a broken job must not take the queue down
            return explain(str(error) or repr(error))

    def _my_turn(self, job: dict) -> bool:
        """Keep the pace YouTube accepts. False when the job or the whole queue was stopped meanwhile."""
        def off() -> bool:
            row = self._row(job["id"])
            return self.closing or bool(self.hold) or job["id"] in self.wanted or not row or row["status"] not in ("queued", "running")

        def silent() -> bool:  # a slot took this song while it was waiting for its look
            return self.live.get(job["id"], {}).get("stage", "pacing") != "pacing"

        with self.changed:
            while not off():
                if checked(self._folder(job["id"])):
                    return True  # YouTube need not be asked again
                now = time.monotonic()
                after = max(self.paced, now) + PACE
                wait = after - now - PACE * BURST
                if wait <= 0:
                    self.paced = after
                    return True
                if job["id"] in self.live:
                    self.live[job["id"]]["stage"] = "pacing"
                    self._touch()
                self.changed.wait_for(lambda: off() or silent(), wait)
            return False

    def _talk(self, job: dict, check: bool = False) -> dict:
        folder = self._folder(job["id"])
        folder.mkdir(parents=True, exist_ok=True)
        with self.changed:
            if job["id"] in self.wanted or self.hold or self.closing:
                return STOPPED
            child = children.start({**job, "folder": str(folder), "check": check}, self.command)
            self.children[job["id"]] = child
        last = children.CRASHED
        try:
            for event in children.events(child):
                if event["type"] not in ("stage", "progress"):
                    last = event
                    continue
                with self.changed:
                    if job["id"] not in self.live:
                        continue  # looked at ahead of its turn: the page says "waiting"
                    self.live[job["id"]].update({key: value for key, value in event.items() if key != "type"})
                    self._touch(progress=True)
        finally:
            with self.changed:
                self.children.pop(job["id"], None)
        return last

    def _next_to_check(self) -> sqlite3.Row | None:
        if self.hold or self._count("status = 'running'") < self.slots:
            return None  # a free slot takes the next song itself
        return next((row for row in self._waiting(AHEAD) if row["id"] not in self.looked and not checked(self._folder(row["id"]))), None)

    def _look_ahead(self) -> None:
        while not self.closing:
            try:
                self._look()
            except sqlite3.Error as error:
                self._unusable(error)

    def _look(self) -> None:
        """Ask YouTube about one song before its turn."""
        with self.changed:
            row = self.changed.wait_for(lambda: self.closing or self._next_to_check())
            if self.closing:
                return
            job = dict(row)
            self.looked.add(job["id"])
            self.checking.add(job["id"])
        result = self._ask(job, check=True)
        with self.changed:
            self.checking.discard(job["id"])
            if result["type"] == "stopped":
                self.looked.discard(job["id"])  # YouTube was not asked: look again when the queue goes on
            self.changed.notify_all()  # a slot may wait for this song; it goes on when this block ends
            row = self._row(job["id"])
            status = row["status"] if row else "cancelled"
            if status == "cancelled":
                shutil.rmtree(self._folder(job["id"]), ignore_errors=True)
            elif result["type"] == "error" and status == "running":
                self.early[job["id"]] = result
            elif result["type"] == "error" and status == "queued" and not result["retry"]:
                self._fail(job["id"], result)

    def _ask_to_stop(self, job_id: int) -> None:
        child = self.children.get(job_id)
        if child:
            children.stop(child)

    def _finish(self, job: dict, result: dict) -> None:
        source = Path(result["path"])
        artist, title = job["artist"] or result["artist"], job["title"] or result["title"]
        shelf = self.library / safe_name(job["genre"] or "Other")
        stem = safe_name(" - ".join(filter(None, [artist, title])))
        moved = False
        try:
            with self._together():  # two songs may want the same name at the same moment
                shelf.mkdir(exist_ok=True)
                names = [stem, *([f"{stem} ({job['quality']}p)"] if job["kind"] == "video" else []), f"{stem} [{job['video_id']}]", *(f"{stem} [{job['video_id']}] {n}" for n in range(2, 100))]
                target = next(file for name in names if not (file := shelf / f"{name}{source.suffix}").exists())
                self._set(job["id"], status="done", path=str(target), bytes=source.stat().st_size, artist=artist, title=title,
                          error=None, error_code=None, detail=None, finished_at=time.time())
                os.replace(source, target)
                moved = True
        except sqlite3.Error:
            if moved:  # a file that the list does not know would be saved a second time after a restart
                try:
                    os.replace(target, source)
                except OSError:
                    result["path"] = str(target)
            raise
        shutil.rmtree(self._folder(job["id"]), ignore_errors=True)
        self.live.pop(job["id"], None)
        self.strikes.clear()

    def _fail(self, job_id: int, result: dict) -> None:
        with self._together():
            if result["code"] in HOLDS:
                self.looked.discard(job_id)
                self._set(job_id, status="queued")
                self._hold({"code": result["code"], "message": result["message"]})
            else:
                self._set(job_id, status="failed", error=result["message"], error_code=result["code"], detail=result.get("detail"), finished_at=time.time())
        self.live.pop(job_id, None)
        if result["code"] in REPEATS:
            self.strikes.add(job_id)
            # In a row means beside each other in the list, as the user sees it: a private video between them breaks the
            # row, also when it was found early.
            row = self.db.execute("SELECT id FROM jobs WHERE status IN ('done', 'failed') AND position <= (SELECT position FROM jobs WHERE id = ?) ORDER BY position DESC LIMIT ?", (job_id, STRIKES))
            if sum(one["id"] in self.strikes for one in row) == STRIKES and self._count("status = 'queued'"):
                self._hold({"code": result["code"], "message": f"{STRIKES} songs in a row failed. The last one: {result['message']}"})

    def close(self) -> None:
        """Stop everything. Running jobs go back in the queue and continue at the next start."""
        with self.changed:
            self.closing = True
            for job_id in list(self.live):
                self.wanted.setdefault(job_id, "queued")
            for job_id in list(self.children):
                self._ask_to_stop(job_id)
            self.changed.notify_all()
        for thread in self.threads:
            thread.join(children.STOP_GRACE + 4)
        with self.changed:
            self.db.close()
        if self.lock:
            self.lock.close()
