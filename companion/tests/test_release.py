"""The two archives of a release, unpacked into one folder as the release says, and the game the companion serves from there."""

import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import pytest

from bias_companion.sitefiles import NEVER, SIDES, TYPES, Site, find_site

ROOT = Path(__file__).resolve().parents[2]
PAGES = ["/", *(f"/{side}/" for side in SIDES)]
pytestmark = pytest.mark.skipif(not (ROOT / ".git").exists(), reason="only a clone of the repository can make a release")


@pytest.fixture(scope="module")
def release(tmp_path_factory):
    """(folder with both archives unpacked, names in the site archive), made by scripts/release.mjs from the files as they are now."""
    node = shutil.which("node")
    assert node, "scripts/release.mjs needs Node.js 22 or newer"
    temp = tmp_path_factory.mktemp("release")
    clone = temp / "clone"
    clone.mkdir()
    # A release is made from a commit, so the files here, new and changed ones included, are committed to a repository of its own.
    env = {**{name: value for name, value in os.environ.items() if not name.startswith("GIT_")},
           **{f"GIT_{who}_{what}": "test@example.com" for who in ("AUTHOR", "COMMITTER") for what in ("NAME", "EMAIL")}}

    def git(*args, tree=clone):
        subprocess.run(["git", f"--git-dir={clone / '.git'}", f"--work-tree={tree}", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", *args],
                       cwd=tree, env=env, check=True)

    git("init", "--quiet")
    git("add", "--all", "--", ".", ":(exclude)art", tree=ROOT)
    git("commit", "--quiet", "--message", "The files as they are now")
    git("reset", "--quiet", "--hard")
    version = json.loads((clone / "package.json").read_text(encoding="utf-8"))["version"]
    subprocess.run([node, "scripts/release.mjs", f"v{version}", str(temp / "out")], cwd=clone, env=env, check=True)
    names = {}
    for part in ("site", "companion"):
        with zipfile.ZipFile(temp / "out" / f"bias-roulette-{version}-{part}.zip") as archive:
            archive.extractall(temp / "unpacked")
            names[part] = [name.split("/", 1)[1] for name in archive.namelist() if not name.endswith("/")]
    return temp / "unpacked" / f"bias-roulette-{version}", names["site"]


NAMED = {
    ".html": [r'\b(?:src|href)="([^"]+)"', r'\bsrcset="([^" ]+)', r"url\(['\"]?([^'\")]+)"],
    ".css": [r"url\(['\"]?([^'\")]+)", r"@import\s+['\"]([^'\"]+)"],
    ".js": [r"(?<![-\w.])(?:from|import)\s*\(?\s*['\"]([^'\"\n]+)['\"]", r"new URL\(\s*['\"]([^'\"\n]+)['\"]\s*,\s*import\.meta\.url"],
    ".webmanifest": [r'"(?:src|url|start_url)"\s*:\s*"([^"]+)"'],
}


def references(path, text):
    """The addresses on this server that a file names, resolved against the file's own address."""
    kind = posixpath.splitext(path)[1] or ".html"
    if kind == ".js":
        text = re.sub(r"^\s*(//|\*).*$", "", text, flags=re.M)
    names = [name for pattern in NAMED.get(kind, []) for name in re.findall(pattern, text)]
    addresses = [urlsplit(urljoin(f"http://game{path}", name)) for name in names if not name.startswith("#")]
    return {address.path for address in addresses if address.netloc == "game" and not address.path.startswith("/_companion/")}


def test_what_counts_as_a_file_that_a_script_names():
    script = """import './a.js'; import b, { c } from "./b.js"; export * from './c.js';
    const d = await import( './d.js' ), e = new URL('../e.json', import.meta.url);
    const from = el('span', 'cup-from'), rest = el('span');
    // import './comment.js'
    """
    assert references("/src/x.js", script) == {"/src/a.js", "/src/b.js", "/src/c.js", "/src/d.js", "/e.json"}


def test_the_companion_serves_everything_a_page_of_the_release_names(release):
    site = Site(find_site(str(release[0])))
    todo, seen, lost = list(PAGES), set(), []
    while todo:
        path = todo.pop()
        if path in seen:
            continue
        seen.add(path)
        answer = site.read(path)
        if answer is None:
            lost.append(path)
        elif answer[0].split(";")[0] not in ("image/png", "image/webp", "font/woff2"):
            todo += references(path, answer[1].decode("utf-8"))
    assert lost == [], "named by a page and refused by the companion"
    assert {".js", ".css", ".woff2", ".svg"} <= {Path(path).suffix for path in seen}, "the way from the pages to their files was found"


def test_the_companion_serves_the_files_of_the_site_archive_and_no_others(release):
    root, published = release
    listed = json.loads((root / "site-files.json").read_text(encoding="utf-8"))
    assert sorted(listed) == sorted(name for name in published if name != "LICENSE"), "every file by the name it has in the archive"
    site = Site(find_site(str(root)))
    refused = [name for name in listed if site.read(f"/{name}") is None]
    assert [name for name in refused if name not in NEVER and Path(name).suffix in TYPES] == []
    for name in ("site-files.json", "companion/pyproject.toml", "companion/bias_companion/web/companion.js", *NEVER):
        assert site.read(f"/{name}") is None


def test_the_companion_starts_from_both_archives_in_one_folder_and_says_so_when_the_site_is_missing(tmp_path, release):
    """What somebody does who downloads the release: the companion of the archive looks for the game by itself."""
    root = release[0]
    made = root.parent.parent / "out"
    with zipfile.ZipFile(made / f"{root.name}-companion.zip") as archive:
        archive.extractall(tmp_path)

    def look(folder):
        code = "from bias_companion import sitefiles; print(sitefiles.__file__); print(sitefiles.find_site())"
        return subprocess.run([sys.executable, "-X", "utf8", "-c", code], cwd=folder / "companion", capture_output=True, text=True, encoding="utf-8")

    alone, both = look(tmp_path / root.name), look(root)
    where = "unpack the site zip and the companion zip into the same folder"
    assert alone.returncode == 1 and str(tmp_path) in alone.stdout and where in alone.stderr
    assert both.returncode == 0 and Path(both.stdout.splitlines()[1]) == root.resolve()
    notes = (made / "notes.md").read_text(encoding="utf-8")
    assert "unpack both zips into the same folder" in notes
    for part in ("site", "companion"):
        assert f"`{root.name}-{part}.zip`" in notes and (made / f"{root.name}-{part}.zip").is_file(), "the notes name the files that are there"


def test_a_page_of_the_build_does_not_ask_for_the_offline_worker_here(tmp_path, release):
    built = (b'<head>\n  <link rel="modulepreload" href="../src/a.0123456789.js">\n  <link rel="manifest" href="../manifest.webmanifest">\n'
             b'  <script type="module" src="../pwa/client.0123456789.js"></script>\n</head>\n')
    (tmp_path / "site-files.json").write_text('["index.html"]', encoding="utf-8")
    (tmp_path / "index.html").write_bytes(built)
    page = Site(tmp_path).read("/")[1]
    assert b"manifest" not in page and b"pwa/" not in page
    assert page.startswith(b'<head>\n  <link rel="modulepreload" href="../src/a.0123456789.js">\n  <link rel="stylesheet" href="/_companion/')
    site = Site(find_site(str(release[0])))
    for path in PAGES:
        assert not re.search(rb'rel="manifest"|pwa/client', site.read(path)[1]), path


def test_the_companion_of_the_release_knows_the_game_as_the_one_in_the_repository_does(release):
    here, there = Site(find_site()), Site(find_site(str(release[0])))
    assert there.exports == here.exports, "the progress file"
    assert {song["side"] for song in there.songs.values()} == set(SIDES)
    assert there.songs.keys() <= here.songs.keys()
