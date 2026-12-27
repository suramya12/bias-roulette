import http.client
import json
import socket
import sqlite3
import threading
import time
from pathlib import Path

import pytest

from bias_companion import desktop, space
from bias_companion.guard import Guard
from bias_companion.server import MAX_SONGS, Companion
from bias_companion.sitefiles import NEVER, TYPES, Site, find_site

SONG = "quick______"
MORE = ["quick1_____", "quick2_____", "private____"]


@pytest.fixture
def server(tmp_path, make_queue):
    root = tmp_path / "site"
    (root / "pop/data").mkdir(parents=True)
    (root / "index.html").write_text("<html><head></head><body></body></html>")
    (root / "secret.json").write_text("{}")
    (root / "site-files.json").write_text(json.dumps(["index.html", "pop/data/data.json"]))
    (root / "pop/data/data.json").write_text(json.dumps({"songs": [{"id": SONG, "t": "Song", "by": "Artist"}, *({"id": one, "t": one, "by": "B"} for one in MORE)]}))
    server = Companion(0, Site(root), make_queue(), {"problems": []})
    threading.Thread(target=server.serve_forever, args=[0.02], daemon=True).start()
    yield server
    server.queue.close()
    server.shutdown()
    server.server_close()


def ask(server, path, method="GET", body=None, address="127.0.0.1", **headers):
    port = server.guard.port
    base = {"Host": f"localhost:{port}", "X-Bias-Session": server.guard.session}
    if method == "POST":
        base |= {"Origin": f"http://localhost:{port}", "Content-Type": "application/json", "X-Bias-Companion": "1"}
    base |= {name.replace("_", "-"): value for name, value in headers.items()}
    connection = http.client.HTTPConnection(address, port, timeout=10)
    connection.request(method, path, None if body is None else json.dumps(body), {k: v for k, v in base.items() if v is not None})
    response = connection.getresponse()
    result = response.status, response.read(), response.headers
    connection.close()
    return result


def test_the_launch_link_gives_a_session(server):
    status, page, headers = ask(server, f"/?key={server.guard.key}", X_Bias_Session=None)
    assert status == 200 and server.guard.session.encode() in page
    assert headers["Cache-Control"] == "no-store" and headers["Referrer-Policy"] == "no-referrer" and "frame-ancestors 'none'" in headers["Content-Security-Policy"]
    status, page, _ = ask(server, "/?key=wrong", X_Bias_Session=None)
    assert status == 401 and server.guard.session.encode() not in page
    assert ask(server, "/_companion/state", X_Bias_Session=server.guard.key)[0] == 401
    assert ask(server, f"/_companion/state?key={server.guard.key}&session={server.guard.session}", X_Bias_Session=None)[0] == 401


def test_the_game_needs_no_proof_and_gives_none_away(server):
    for path in ("/", "/pop/data/data.json", "/_companion/companion.js", "/_companion/companion.css"):
        status, body, headers = ask(server, path, X_Bias_Session=None)
        assert status == 200, path
        assert server.guard.session.encode() not in body and server.guard.key.encode() not in body
        assert headers["Access-Control-Allow-Origin"] is None and headers["Cross-Origin-Resource-Policy"] == "same-origin"
    assert b"/_companion/companion.js" in ask(server, "/", X_Bias_Session=None)[1]


@pytest.mark.parametrize("path, body", [
    ("/_companion/state", None), ("/_companion/song?id=" + SONG, None), ("/_companion/history", None), ("/_companion/events", None), ("/_companion/none", None),
    ("/_companion/jobs", {"ids": [SONG]}), ("/_companion/queue/pause", {}), ("/_companion/library/show", {}), ("/_companion/jobs/1/cancel", {}),
])
def test_every_call_needs_the_proof(server, path, body):
    for proof in (None, "", "x", server.guard.session + "x", server.guard.session[:-1], "\xe4"):
        status, answer, _ = ask(server, path, "GET" if body is None else "POST", body, X_Bias_Session=proof)
        assert status == 401 and b"Open the link" in answer
    assert not server.queue.list()


def test_the_proof_is_new_at_every_start_and_never_printed(server, tmp_path, make_queue, capfd):
    assert ask(server, "/_companion/state")[0] == 200 and ask(server, f"/?key={server.guard.key}")[0] == 200
    assert server.guard.session not in "".join(capfd.readouterr()) and server.guard.session not in server.link
    assert Guard(server.guard.port).session != server.guard.session


@pytest.mark.parametrize("other", ['prefs={"theme":"dark"}', "a[b]=1", "name=John Doe", 'ph={"id":"1","$sesid":[1,2]}', "x:y=1", "=", "", 'q="open', "ä=ö"])
def test_cookies_are_not_read_and_none_is_set(server, other):
    # A browser sends a cookie of localhost to every port of it. An older version kept its proof in this one.
    old = f"bias_companion_{server.guard.port}={server.guard.session}"
    for cookie in (other, old, f"{other}; {old}", f"{old}; {other}"):
        assert ask(server, "/_companion/state", Cookie=cookie.encode())[0] == 200
        assert ask(server, "/_companion/state", Cookie=cookie.encode(), X_Bias_Session=None)[0] == 401
        assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]}, Cookie=cookie.encode(), X_Bias_Session=None)[0] == 401
    for path in (f"/?key={server.guard.key}", "/", "/_companion/state", "/_companion/none"):
        assert ask(server, path)[2]["Set-Cookie"] is None


def test_the_page_opens_as_localhost_where_youtube_plays(server):
    assert server.link.startswith(f"http://localhost:{server.guard.port}/")
    status, _, headers = ask(server, "/pop/", Host=server.guard.number)
    assert (status, headers["Location"]) == (302, f"http://localhost:{server.guard.port}/pop/")
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]}, Host=server.guard.number)[0] == 421


@pytest.mark.parametrize("path", ["/secret.json", "/site-files.json", "/../x", "/%2e%2e/%2e%2e/secret.json", "/pop/", "/C:/Windows/win.ini", "/index.html%00"])
def test_only_published_files_are_served(server, path):
    assert ask(server, path)[0] == 404


@pytest.mark.parametrize("path", [
    "/%5C%5Chost%5Cshare%5Cf.js", "/pop/%5C%5Chost%5Cshare%5Cf.js", "/%5C%5C%3F%5CUNC%5Chost%5Cshare%5Cf.js", "/%5C%5C.%5Cpipe%5Cx",
    "/pop/..%5C..%5Cf.js", "/pop/data/../../../f.js", "/C:/f.js", "/pop/C%3Af.js", "/pop/data/data.json:x", "/secret.json",
])
def test_a_path_outside_the_list_never_reaches_the_file_system(server, monkeypatch, path):
    # Only to look whether \\host\share exists would make Windows contact that host, with the name of the user.
    asked = []

    def look(self, *args, **more):
        asked.append(self)
        raise FileNotFoundError(self)  # so that this test never contacts it either
    for name in ("resolve", "is_file", "exists", "stat"):
        monkeypatch.setattr(Path, name, look)
    assert ask(server, path)[0] == 404
    assert asked == []


def test_every_published_file_is_served():
    site = Site(find_site())
    files = [file for entry in site.public for file in ((site.root / entry).rglob("*") if entry.endswith("/") else [site.root / entry])]
    names = [file.relative_to(site.root).as_posix() for file in files if file.suffix in TYPES and file.name not in NEVER]
    assert len(names) > 50 and [name for name in names if not site.read(f"/{name}")] == []


@pytest.mark.parametrize("change, status", [
    ({"Host": "evil.example"}, 421), ({"Host": "127.0.0.1:1"}, 421), ({"X_Bias_Session": None}, 401), ({"X_Bias_Session": "x=y"}, 401),
    ({"Origin": None}, 403), ({"Origin": "null"}, 403), ({"Origin": "http://evil.example"}, 403), ({"Origin": "http://127.0.0.1:1"}, 403),
    ({"X_Bias_Companion": None}, 403), ({"Content_Type": "text/plain"}, 403),
])
def test_other_pages_cannot_queue_anything(server, change, status):
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]}, **change)[0] == status
    assert not server.queue.list()


def test_a_refusal_arrives_even_when_the_body_is_slow(server):
    with socket.create_connection(("127.0.0.1", server.guard.port), timeout=5) as line:
        line.sendall(f"POST /_companion/jobs HTTP/1.1\r\nHost: {server.guard.host}\r\nContent-Length: 20\r\n\r\n".encode())
        for _ in range(4):
            time.sleep(0.1)
            line.sendall(b"12345")
        answer = b"".join(iter(lambda: line.recv(4096), b""))
    assert answer.startswith(b"HTTP/1.1 401") and b"Open the link" in answer


def test_other_pages_cannot_read_the_queue(server):
    assert ask(server, "/_companion/state", Sec_Fetch_Site="cross-site")[0] == 403
    assert ask(server, "/_companion/state", Host="evil.example")[0] == 421


def test_only_songs_of_the_game(server):
    for ids in ([], ["AAAAAAAAAAA"], ["https://x"], "quick"):
        assert ask(server, "/_companion/jobs", "POST", {"ids": ids})[0] == 409
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG], "quality": "wav"})[0] == 409


def test_a_collection_of_the_whole_game_can_be_queued(server, monkeypatch):
    monkeypatch.setattr(space, "free", lambda folder: 10**12)
    server.queue.pause_all()
    server.site.songs = Site(find_site()).songs
    everything = list(server.site.songs)
    assert len(everything) > 5000
    status, body, _ = ask(server, "/_companion/jobs", "POST", {"ids": everything})
    assert status == 200 and json.loads(body)["added"] == len(everything)
    status, body, _ = ask(server, "/_companion/jobs", "POST", {"ids": everything[:1] * (MAX_SONGS + 1)})
    assert status == 409 and json.loads(body)["error"] == f"At most {MAX_SONGS:,} songs can be added at once."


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
    connection.request("GET", "/_companion/events", headers={"Host": server.guard.host, "X-Bias-Session": server.guard.session})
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


def test_every_song_has_a_name_beside_its_title(tmp_path):
    for side in ("bollywood", "pop"):
        (tmp_path / side / "data").mkdir(parents=True)
    film = {"t": "Song", "film": "Film", "year": 2005}
    (tmp_path / "site-files.json").write_text("[]")
    (tmp_path / "pop/data/data.json").write_text(json.dumps({"songs": [{"id": "pop", "t": "Song", "by": "Artist"}]}))
    (tmp_path / "bollywood/data/data.json").write_text(json.dumps({"songs": [
        {"id": "sung", **film, "singers": ["A", "B"], "composer": "C", "stars": ["D"]}, {"id": "composed", **film, "singers": [], "composer": "C", "stars": ["D"], "by": "C (music)"},
        {"id": "played", **film, "singers": [], "composer": "", "stars": ["D", "E"]},
        {"id": "on screen", **film, "singers": [], "composer": "", "stars": ["D"], "by": "D (on screen)"}]}))
    assert {song["video_id"]: song["artist"] for song in Site(tmp_path).songs.values()} == {"pop": "Artist", "sung": "A, B", "composed": "C", "played": "D, E", "on screen": "D"}
    songs = Site(find_site()).songs.values()
    assert [song["artist"] for song in songs if song["artist"].endswith(("(music)", "(on screen)"))] == [], "that is no part of a name"
    assert [song["video_id"] for song in songs if not song["artist"]] == [], "these would be tagged with the channel of the upload"


def make_site(root, **scripts):
    """A small game with these published scripts."""
    (root / "src").mkdir(parents=True)
    (root / "pop/src/cup").mkdir(parents=True)
    (root / "site-files.json").write_text(json.dumps(["src/progress.js", "src/passport.js", "pop/src/"]))
    for name, text in {"src/progress.js": "export function exportAll() {}", **scripts}.items():
        (root / name).write_text(text, encoding="utf-8")
    return Site(root)


@pytest.mark.parametrize("scripts, exports", [
    ({}, False),
    ({"src/passport.js": "import { importAll } from './progress.js';"}, False),
    ({"src/unpublished.js": "import { exportAll } from './progress.js';"}, False),
    ({"src/passport.js": "import { exportAll } from './progress.js';"}, True),
    ({"pop/src/cup/view.js": "(await import('../../../src/progress.js')).exportAll();"}, True),
])
def test_progress_is_offered_only_when_a_visitor_can_export_it(tmp_path, make_queue, scripts, exports):
    server = Companion(0, make_site(tmp_path / "site", **scripts), make_queue(), {"problems": []})
    threading.Thread(target=server.serve_forever, args=[0.02], daemon=True).start()
    try:
        assert json.loads(ask(server, "/_companion/state")[1])["progress"] is exports
    finally:
        server.queue.close()
        server.shutdown()
        server.server_close()


def test_the_readme_promises_a_progress_file_only_when_there_is_one():
    site = Site(find_site())
    readme = (site.root / "companion/README.md").read_text(encoding="utf-8")
    assert ("Add a progress file" in readme) == site.exports, "Say in companion/README.md, under 'In the game', what the public site can do now."
    assert ("no way to bring those here yet" in readme) != site.exports


def silent_cups(site):
    """The game has cups, but no script tells the companion which songs a finished cup had."""
    scripts = site.scripts()
    return any("/cup/" in name for name in scripts) and not any("bias:songs" in text for text in scripts.values())


def test_a_cup_of_the_game_names_its_songs(tmp_path):
    """Holds now because the game has no cups. A cup that never sends bias:songs would leave its button missing."""
    assert not silent_cups(Site(find_site())), "The result of a finished cup must send bias:songs: see companion.js."
    assert silent_cups(make_site(tmp_path / "silent", **{"pop/src/cup/result.js": "export function result() {}"}))
    assert not silent_cups(make_site(tmp_path / "speaks", **{"pop/src/cup/result.js": "new CustomEvent('bias:songs')"}))


def test_the_public_site_has_no_trace_of_the_companion():
    root = find_site()
    listed = [root / entry for entry in json.loads((root / "site-files.json").read_text(encoding="utf-8"))]
    files = [file for entry in listed for file in ([entry] if entry.is_file() else entry.rglob("*")) if file.suffix in (".html", ".js", ".css", ".json", ".txt", ".svg")]
    assert len(files) > 30 and root / "src/progress.js" in files
    for file in files:
        text = file.read_text(encoding="utf-8").lower()
        # The word itself may stand in the title of a song: "Constant Companion".
        words = ("yt-dlp", "127.0.0.1", "localhost") + (() if "data" in file.relative_to(root).parts else ("companion",))
        assert not [word for word in words if word in text], file


def test_a_list_of_songs_in_use_gets_an_answer(server):
    other = sqlite3.connect(server.queue.private / "library.sqlite3", isolation_level=None)
    other.execute("BEGIN IMMEDIATE")
    status, body, _ = ask(server, "/_companion/jobs", "POST", {"ids": [SONG]})
    assert status == 503 and "Another program holds" in json.loads(body)["error"]
    assert ask(server, "/_companion/state")[0] == 200  # reading goes on
    other.close()
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]})[0] == 200


def test_no_other_program_can_answer_for_localhost(server):
    if not server.second:
        pytest.skip("no IPv6 on this computer")
    assert ask(server, "/", address="::1")[0] == 200
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]}, address="::1", Origin="http://evil.example")[0] == 403
    with socket.socket(socket.AF_INET6) as other, pytest.raises(OSError):
        other.bind(("::1", server.guard.port))


def test_does_not_start_when_another_program_has_the_ipv6_side(server, tmp_path, make_queue):
    with socket.socket(socket.AF_INET6) as other:
        try:
            other.bind(("::1", 0))
        except OSError:
            pytest.skip("no IPv6 on this computer")
        other.listen()
        with pytest.raises(OSError):
            Companion(other.getsockname()[1], server.site, server.queue, {"problems": []})


def test_the_offline_worker_is_never_served(server):
    (server.site.root / "sw.js").write_text("x")
    server.site.public += ("sw.js",)
    assert ask(server, "/sw.js")[0] == 404


def test_a_whole_collection_with_a_song_that_left_the_game(server, until):
    status, body, _ = ask(server, "/_companion/jobs", "POST", {"ids": [SONG, *MORE, "AAAAAAAAAAA"]})
    answer = json.loads(body)
    assert (status, answer["added"], answer["already"], answer["unknown"]) == (200, 4, 0, 1)
    until(lambda: server.queue.overview()["open"] == 0)
    history = json.loads(ask(server, "/_companion/history?group=saved&search=artist")[1])
    assert [job["title"] for job in history["jobs"]] == ["Song"] and not history["more"]
    assert [job["status"] for job in json.loads(ask(server, "/_companion/song?id=private____")[1])["jobs"]] == ["failed"]
    assert ask(server, "/_companion/history?group=x")[0] == 409
    assert ask(server, "/_companion/history?skip=-1")[0] == 200


def test_the_whole_queue_can_be_held(server):
    assert json.loads(ask(server, "/_companion/queue/pause", "POST", {})[1])["hold"]["code"] == "paused"
    ask(server, "/_companion/jobs", "POST", {"ids": [SONG, *MORE]})
    first, second, *_ = json.loads(ask(server, "/_companion/state")[1])["jobs"]
    assert ask(server, f"/_companion/jobs/{second['id']}/move", "POST", {"to": "first"})[0] == 200
    assert [job["id"] for job in server.queue.list()][:2] == [second["id"], first["id"]]
    assert ask(server, f"/_companion/jobs/{second['id']}/move", "POST", {})[0] == 409
    assert json.loads(ask(server, "/_companion/queue/cancel", "POST", {})[1]) == {"cancelled": 4}
    assert ask(server, "/_companion/queue/explode", "POST", {})[0] == 404


def test_show_in_folder(server, until, monkeypatch):
    shown = []
    monkeypatch.setattr(desktop, "show", lambda path: shown.append(path) or True)
    job = json.loads(ask(server, "/_companion/jobs", "POST", {"ids": [SONG]})[1])["jobs"][0]
    until(lambda: server.queue.get(job["id"])["status"] == "done")
    assert ask(server, f"/_companion/jobs/{job['id']}/show", "POST", {})[0] == 200
    assert ask(server, "/_companion/library/show", "POST", {})[0] == 200
    assert shown == [server.queue.path(job["id"]), server.queue.library]
    server.queue.path(job["id"]).unlink()
    status, body, _ = ask(server, f"/_companion/jobs/{job['id']}/show", "POST", {})
    assert status == 409 and b"no longer there" in body
    # A folder in the place of the song: on a Mac it could be an app, which "open" would start.
    server.queue.path(job["id"]).mkdir()
    assert ask(server, f"/_companion/jobs/{job['id']}/show", "POST", {})[0] == 409
    assert len(shown) == 2


def test_the_file_manager_command(tmp_path):
    file = tmp_path / "A, B - C.m4a"
    file.write_text("")
    assert desktop.command(file, "win32").endswith(f'explorer.exe" /select,"{file}"')
    assert desktop.command(tmp_path, "win32").endswith(f'explorer.exe" "{tmp_path}"')
    assert desktop.command(file, "darwin") == ["open", "-R", str(file)]


def test_nothing_is_queued_while_a_program_is_missing(server, monkeypatch):
    problem = {"blocking": True, "text": "ffmpeg was not found.", "fix": "Install it."}
    server.tools = {"problems": [problem]}
    monkeypatch.setattr("bias_companion.server.check", lambda: {"problems": [problem]})
    status, body, _ = ask(server, "/_companion/jobs", "POST", {"ids": [SONG]})
    assert status == 409 and b"ffmpeg was not found. Install it." in body and not server.queue.list()
    monkeypatch.setattr("bias_companion.server.check", lambda: {"problems": []})
    assert ask(server, "/_companion/jobs", "POST", {"ids": [SONG]})[0] == 200
