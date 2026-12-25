"""Stands in for bias_companion.worker: same messages, no network. The video id says how it behaves."""

import json
import os
import sys
import threading
import time
from pathlib import Path

job = json.loads(sys.stdin.readline())
stop = threading.Event()
threading.Thread(target=lambda: (sys.stdin.readline(), stop.set()), daemon=True).start()
folder, behaviour = Path(job["folder"]), job["video_id"].strip("_")


def emit(**event):
    print(json.dumps(event), flush=True)


def note(what):
    """A diary of all workers, for tests about their order. Each has its own file: on Windows two that append to one file overwrite each other."""
    diary = folder.parents[1] / "diary"
    diary.mkdir(exist_ok=True)
    with open(diary / str(os.getpid()), "a", encoding="utf-8") as mine:
        mine.write(f"{time.perf_counter()} {what} {behaviour}\n")  # one clock for the whole machine


def fail(code, message, retry=False):
    (folder / "youtube.json").unlink(missing_ok=True)
    emit(type="error", code=code, message=message, detail="", retry=retry)
    sys.exit(1)


tries = folder / "tries"
tries.write_text(str(int(tries.read_text() if tries.exists() else 0) + 1))
if not (folder / "youtube.json").exists():
    emit(type="stage", stage="checking")
    note("check")
    if behaviour.startswith("wait"):
        time.sleep(0.6)
    if behaviour == "crash":
        sys.exit(3)
    if behaviour.startswith("private"):
        fail("private", "This video is private.")
    if behaviour == "flaky" and tries.read_text() == "1" or behaviour.startswith("offline"):
        fail("network", "The connection to YouTube failed.", retry=True)
    if behaviour == "limit" and tries.read_text() == "1":
        fail("limit", "YouTube is limiting this connection.")
    if behaviour == "bot-check" and tries.read_text() == "1":
        fail("bot-check", "YouTube wants proof that a person is asking.")
    if behaviour == "deaf":
        time.sleep(60)
    (folder / "youtube.json").write_text("{}")
    note("checked")
if job.get("check"):
    emit(type="checked")
    sys.exit(0)
emit(type="stage", stage="downloading")
note("download")
part = folder / "media.part"
for step in range(int(part.read_text()) if part.exists() else 0, 1 if behaviour.startswith("quick") else 200 if behaviour == "long" else 40):
    if stop.wait(float(os.environ.get("FAKE_STEP", 0.02))):
        emit(type="stopped")
        sys.exit(0)
    part.write_text(str(step))
    emit(type="progress", downloaded=step * 100_000, total=4_000_000, speed=5_000_000, eta=1)
(folder / "media.m4a").write_bytes(b"sound")
note("done")
emit(type="done", path=str(folder / "media.m4a"), title="From YouTube", artist="Someone")
