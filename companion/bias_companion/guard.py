"""Who may talk to the companion.

The server listens on 127.0.0.1, but any web page open on this computer can still send requests
there. Four checks keep them out:
  1. Host must be this server's own address (stops DNS rebinding).
  2. The browser must hold the session cookie, which only the link printed at launch hands out.
  3. A request that changes something must carry this server's exact Origin.
  4. It must be JSON with a header of our own, which another site cannot send without CORS,
     and no CORS header is ever returned.
"""

from __future__ import annotations

import hmac
import secrets

HEADER = "X-Bias-Companion"


class Guard:
    def __init__(self, port: int):
        self.port = port
        self.key = secrets.token_urlsafe(32)      # in the link printed at launch
        self.session = secrets.token_urlsafe(32)  # in the cookie that link is swapped for
        self.cookie = f"bias_companion_{port}"    # cookies are shared by every port of a host
        # The page must be opened as "localhost": from 127.0.0.1, YouTube refuses to play most music videos.
        self.host = f"localhost:{port}"
        self.number = f"127.0.0.1:{port}"

    def host_ok(self, headers) -> bool:
        return headers.get("Host", "").lower() == self.host

    def key_ok(self, key: str) -> bool:
        return hmac.compare_digest(key.encode(), self.key.encode())

    def cookie_header(self) -> str:
        return f"{self.cookie}={self.session}; Path=/; HttpOnly; SameSite=Strict"

    def session_ok(self, headers) -> bool:
        """Every program on localhost sees the same cookies, so others stand beside ours, in any form.
        Python's SimpleCookie gives up on the whole header at the first one it cannot read."""
        sent = (one.strip().partition("=") for one in headers.get("Cookie", "").split(";"))
        return any(name == self.cookie and hmac.compare_digest(value.encode(), self.session.encode()) for name, _, value in sent)

    def same_site(self, headers) -> bool:
        """Browsers say where a request comes from. 'none' is an address typed by the user."""
        return headers.get("Sec-Fetch-Site", "none") in ("same-origin", "none")

    def write_ok(self, headers) -> bool:
        return (
            headers.get("Origin", "") == f"http://{self.host}"
            and headers.get(HEADER) == "1"
            and headers.get("Content-Type", "").split(";")[0].strip().lower() == "application/json"
        )
