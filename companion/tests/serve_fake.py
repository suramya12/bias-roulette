"""The real companion and the real game with a stand-in for the download. Used by browser.mjs.

Usage: serve_fake.py PORT LIBRARY. Prints the link, and "shown PATH" instead of opening the file manager.
On stdin, "limit" puts the queue on hold the way YouTube's limit does, "fast" shortens the stand-in's downloads,
and between "lock" and "unlock" another program holds the list of songs. "export" and "no export" say whether the
public site can give a progress file; test_server.py checks how the companion finds that out.
"""

import os
import sqlite3
import sys
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from bias_companion import desktop, jobs  # noqa: E402
from bias_companion.server import Companion  # noqa: E402
from bias_companion.sitefiles import Site, find_site  # noqa: E402


jobs.PACE = 0
jobs.BUSY = jobs.STORE_AGAIN = 0.2
desktop.show = lambda path: print("shown", path, flush=True) or True
queue = jobs.Queue(Path(sys.argv[2]), 2, [sys.executable, str(HERE / "fake_worker.py")])
server = Companion(int(sys.argv[1]), Site(find_site()), queue, {"problems": []})
print(server.link, flush=True)
threading.Thread(target=server.serve_forever, daemon=True).start()
for line in sys.stdin:
    if line.strip() == "fast":
        os.environ["FAKE_STEP"] = "0.002"
    if line.strip() == "lock":
        other = sqlite3.connect(queue.private / "library.sqlite3", isolation_level=None, check_same_thread=False)
        other.execute("BEGIN IMMEDIATE")
    if line.strip() == "unlock":
        other.close()
    if line.strip() in ("export", "no export"):
        server.site.exports = line.strip() == "export"
        print("exports", server.site.exports, flush=True)
    if line.strip() == "limit":
        with queue.changed:
            queue._hold({"code": "limit", "message": "YouTube is limiting this connection because it asked for many videos. Continue in about an hour."})
queue.close()
server.shutdown()
server.server_close()
