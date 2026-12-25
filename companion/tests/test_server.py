import http.client
import json
import threading

import pytest

from bias_companion.server import Companion
from bias_companion.sitefiles import Site, find_site

SONG = "quick______"


@pytest.fixture
def server(tmp_path, make_queue):
    root = tmp_path / "site"
    (root / "pop/data").mkdir(parents=True)
    (root / "index.html").write_text("<html><head></head><body></body></html>")
    (root / "secret.json").write_text("{}")
    (root / "site-files.json").write_text(json.dumps(["index.html", "pop/data/data.json"]))
    (root / "pop/data/data.json").write_text(json.dumps({"songs": [{"id": SONG, "t": "Song", "by": "Artist"}]}))
    server = Companion(0, Site(root), make_queue(), {"problems": []})
    threading.Thread(target=server.serve_forever, args=[0.02], daemon=True).start()
    yield server
    server.queue.close()
    server.shutdown()
    server.server_close()


def ask(server, path, method="GET", body=None, **headers):
    port = server.guard.port
    base = {"Host": f"localhost:{port}", "Cookie": f"{server.guard.cookie}={server.guard.session}"}
    if method == "POST":
        base |= {"Origin": f"http://localhost:{port}", "Content-Type": "application/json", "X-Bias-Companion": "1"}
    base |= {name.replace("_", "-"): value for name, value in headers.items()}
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    connection.request(method, path, None if body is None else json.dumps(body), {k: v for k, v in base.items() if v is not None})
    response = connection.getresponse()
    result = response.status, response.read(), response.headers
    connection.close()
    return result


def test_the_launch_link_gives_a_session(server):
    status, _, headers = ask(server, f"/?key={server.guard.key}", Cookie=None)
    assert (status, headers["Location"]) == (303, "/")
    assert "HttpOnly" in headers["Set-Cookie"] and "SameSite=Strict" in headers["Set-Cookie"]
    assert ask(server, "/?key=wrong", Cookie=None)[0] == 401
    assert ask(server, "/", Cookie=None)[0] == 401
    status, page, headers = ask(server, "/")
    assert status == 200 and b"/_companion/companion.js" in page
    assert headers["Access-Control-Allow-Origin"] is None


def test_the_page_opens_as_localhost_where_youtube_plays(server):
    assert server.link.startswith(f"http://localhost:{server.guard.port}/")
    status, _, headers = ask(server, "/pop/", Host=server.guard.number)
    assert (status, headers["Location"]) == (302, f"http://localhost:{server.guard.port}/pop/")
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]}, Host=server.guard.number)[0] == 421


@pytest.mark.parametrize("path", ["/secret.json", "/site-files.json", "/../x", "/%2e%2e/%2e%2e/secret.json", "/pop/", "/C:/Windows/win.ini", "/index.html%00"])
def test_only_published_files_are_served(server, path):
    assert ask(server, path)[0] == 404


@pytest.mark.parametrize("change, status", [
    ({"Host": "evil.example"}, 421), ({"Host": "127.0.0.1:1"}, 421), ({"Cookie": None}, 401), ({"Cookie": "x=y"}, 401),
    ({"Origin": None}, 403), ({"Origin": "null"}, 403), ({"Origin": "http://evil.example"}, 403), ({"Origin": "http://127.0.0.1:1"}, 403),
    ({"X_Bias_Companion": None}, 403), ({"Content_Type": "text/plain"}, 403),
])
def test_other_pages_cannot_queue_anything(server, change, status):
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]}, **change)[0] == status
    assert not server.queue.list()


def test_other_pages_cannot_read_the_queue(server):
    assert ask(server, "/_companion/state", Sec_Fetch_Site="cross-site")[0] == 403
    assert ask(server, "/_companion/state", Host="evil.example")[0] == 421


def test_only_songs_of_the_game(server):
    for ids in ([], ["AAAAAAAAAAA"], ["https://x"], "quick", [SONG] * 201):
        assert ask(server, "/_companion/jobs", "POST", {"ids": ids})[0] == 409
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG], "quality": "wav"})[0] == 409


def test_a_song_goes_from_click_to_file(server, until):
    status, body, _ = ask(server, "/_companion/jobs", "POST", {"ids": [SONG]})
    assert status == 200
    job = json.loads(body)["jobs"][0]
    until(lambda: json.loads(ask(server, "/_companion/state")[1])["jobs"][0]["status"] == "done")
    assert server.queue.path(job["id"]).name == "Artist - Song.m4a"
    assert ask(server, f"/_companion/jobs/{job['id']}/pause", "POST", {})[0] == 409
    assert ask(server, "/_companion/jobs/999/cancel", "POST", {})[0] == 409
    assert ask(server, "/_companion/jobs/1/delete", "POST", {})[0] == 404


def test_changes_are_pushed(server):
    connection = http.client.HTTPConnection("127.0.0.1", server.guard.port, timeout=10)
    connection.request("GET", "/_companion/events", headers={"Host": server.guard.host, "Cookie": f"{server.guard.cookie}={server.guard.session}"})
    events = connection.getresponse()
    assert json.loads(events.readline().removeprefix(b"data: "))["jobs"] == []
    ask(server, "/_companion/jobs", "POST", {"ids": [SONG]})
    seen = set()
    while "done" not in seen:
        line = events.readline()
        if line.startswith(b"data: "):
            seen |= {job["status"] for job in json.loads(line.removeprefix(b"data: "))["jobs"]}
    connection.close()


def test_reads_the_real_game():
    site = Site(find_site())
    assert len(site.songs) > 5000
    assert site.read("/kpop/")[1].count(b"/_companion/companion.js") == 1
    assert site.read("/scripts/serve.mjs") is None and site.read("/companion/pyproject.toml") is None
