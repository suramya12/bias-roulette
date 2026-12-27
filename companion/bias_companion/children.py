"""Worker processes: start one, read what it says, ask it to stop, end it when it does not listen."""

from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import threading
from collections.abc import Iterator
from pathlib import Path

WORKER = [sys.executable, "-m", "bias_companion.worker"]
STOP_GRACE = 6  # seconds a worker gets to stop by itself
CRASHED = {"type": "error", "code": "crash", "message": "The download stopped unexpectedly.", "detail": "", "retry": True}


def start(job: dict, command: list[str] | None = None) -> subprocess.Popen:
    env = {**os.environ, "PYTHONPATH": os.pathsep.join(filter(None, [str(Path(__file__).resolve().parents[1]), os.environ.get("PYTHONPATH")]))}
    # A console or process group of its own, so Ctrl+C in the companion's window reaches only the companion.
    extra = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {"start_new_session": True}
    child = subprocess.Popen(command or WORKER, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             text=True, encoding="utf-8", env=env, **extra)
    try:
        child.stdin.write(json.dumps(job) + "\n")
        child.stdin.flush()
    except OSError:
        pass  # it is gone already: events() ends at once, and that counts as a crash
    return child


def events(child: subprocess.Popen) -> Iterator[dict]:
    """Every message until the worker ends. The process and its pipes are closed afterwards."""
    try:
        for line in child.stdout:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if isinstance(event, dict) and "type" in event:
                yield event
        child.wait()
    finally:
        for pipe in (child.stdin, child.stdout):
            try:
                pipe.close()
            except OSError:
                pass


def stop(child: subprocess.Popen) -> None:
    try:
        child.stdin.write("stop\n")
        child.stdin.flush()
    except (OSError, ValueError):
        pass
    timer = threading.Timer(STOP_GRACE, end, [child])
    timer.daemon = True
    timer.start()


def end(child: subprocess.Popen) -> None:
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
