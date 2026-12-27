"""Who may talk to the companion.

The server listens on 127.0.0.1, but any web page open on this computer can still send requests
there. Four checks keep them out of everything under /_companion/ that says or does something:
  1. Host must be this server's own address (stops DNS rebinding).
  2. A header must hold the proof that only the link printed at launch hands out. The page keeps it in
     its localStorage, which belongs to this port alone. It is never a cookie: a browser sends those to
     every program on localhost, whatever its port. Nor is it ever in an address.
  3. A request that changes something must carry this server's exact Origin.
  4. It must be JSON with a header of our own, which another site cannot send without CORS,
     and no CORS header is ever returned.
The game's own files are the public site's and hold nothing private: they need the first check only.
"""

from __future__ import annotations

import hmac
import secrets

HEADER = "X-Bias-Companion"
PROOF = "X-Bias-Session"


class Guard:
    def __init__(self, port: int):
        self.port = port
        self.key = secrets.token_urlsafe(32)      # in the link printed at launch
        self.session = secrets.token_urlsafe(32)  # the proof that link is swapped for, new at every start
        # The page must be opened as "localhost": from 127.0.0.1, YouTube refuses to play most music videos.
        self.host = f"localhost:{port}"
        self.number = f"127.0.0.1:{port}"

    def host_ok(self, headers) -> bool:
        return headers.get("Host", "").lower() == self.host

    def key_ok(self, key: str) -> bool:
        return hmac.compare_digest(key.encode(), self.key.encode())

    def session_ok(self, headers) -> bool:
        return hmac.compare_digest(headers.get(PROOF, "").encode(), self.session.encode())

    def same_site(self, headers) -> bool:
        """Browsers say where a request comes from. 'none' is an address typed by the user."""
        return headers.get("Sec-Fetch-Site", "none") in ("same-origin", "none")

    def write_ok(self, headers) -> bool:
        return (
            headers.get("Origin", "") == f"http://{self.host}"
            and headers.get(HEADER) == "1"
            and headers.get("Content-Type", "").split(";")[0].strip().lower() == "application/json"
        )
