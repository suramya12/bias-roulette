"""The real companion and the real game with a stand-in for the download. Used by browser.mjs.

Usage: serve_fake.py PORT LIBRARY. Prints the link, and "shown PATH" instead of opening the file manager.
On stdin, "limit" puts the queue on hold the way YouTube's limit does, and "fast" shortens the stand-in's downloads.
"""

import os
import sys
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from bias_companion import desktop, jobs  # noqa: E402
from bias_companion.server import Companion  # noqa: E402
from bias_companion.sitefiles import TYPES, Site, find_site  # noqa: E402


class GameWithProgress(Site):
    def read(self, path):
        found = super().read(path)
        if not found and path == "/src/progress.js":
            return TYPES[".js"], (HERE / "stand_in_progress.js").read_bytes()
        return found


jobs.PACE = 0
desktop.show = lambda path: print("shown", path, flush=True) or True
queue = jobs.Queue(Path(sys.argv[2]), 2, [sys.executable, str(HERE / "fake_worker.py")])
server = Companion(int(sys.argv[1]), GameWithProgress(find_site()), queue, {"problems": []})
print(server.link, flush=True)
threading.Thread(target=server.serve_forever, daemon=True).start()
for line in sys.stdin:
    if line.strip() == "fast":
        os.environ["FAKE_STEP"] = "0.002"
    if line.strip() == "limit":
        with queue.changed:
            queue._hold({"code": "limit", "message": "YouTube is limiting this connection because it asked for many videos. Continue in about an hour."})
queue.close()
server.shutdown()
server.server_close()
