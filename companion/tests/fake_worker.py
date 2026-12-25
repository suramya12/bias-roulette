"""Stands in for bias_companion.worker: same messages, no network. The video id says how it behaves."""

import json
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


tries = folder / "tries"
tries.write_text(str(int(tries.read_text() if tries.exists() else 0) + 1))
emit(type="stage", stage="checking")
if behaviour == "crash":
    sys.exit(3)
if behaviour == "private":
    emit(type="error", code="private", message="This video is private.", detail="", retry=False)
    sys.exit(1)
if behaviour == "flaky" and tries.read_text() == "1" or behaviour == "offline":
    emit(type="error", code="network", message="The connection to YouTube failed.", detail="", retry=True)
    sys.exit(1)
if behaviour == "deaf":
    time.sleep(60)
emit(type="stage", stage="downloading")
part = folder / "media.part"
for step in range(int(part.read_text()) if part.exists() else 0, 1 if behaviour == "quick" else 40):
    if stop.wait(0.02):
        emit(type="stopped")
        sys.exit(0)
    part.write_text(str(step))
    emit(type="progress", downloaded=step, total=40, speed=1.0, eta=1)
(folder / "media.m4a").write_bytes(b"sound")
emit(type="done", path=str(folder / "media.m4a"), title="From YouTube", artist="Someone")
