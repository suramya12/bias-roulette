import json
import re
import shlex
import socket
import sqlite3
import sys
import threading
from pathlib import Path

import pytest

from bias_companion import children, cli, jobs
from bias_companion.jobs import Queue


@pytest.fixture
def run(tmp_path, monkeypatch, capsys):
    """The command line with the stand-in worker and every tool present."""
    from conftest import FAKE
    monkeypatch.setattr(children, "WORKER", FAKE)
    monkeypatch.setattr(cli, "check", lambda: {**dict.fromkeys(("yt_dlp", "yt_dlp_ejs", "ffmpeg", "ffprobe", "js_runtime"), "1.0"), "update": "UPDATE", "problems": []})

    def call(command, *args):
        code = cli.main([command, *args, "--library", str(tmp_path / "songs")])
        out = capsys.readouterr()
        return code, out.out, out.err
    return call


def test_help_shows_examples(capsys):
    assert cli.main([]) == 0
    assert "bias-companion doctor" in capsys.readouterr().out
    for command in ("serve", "get", "list", "doctor"):
        with pytest.raises(SystemExit) as end:
            cli.main([command, "--help"])
        out = capsys.readouterr().out
        assert end.value.code == 0 and f"examples:\n  bias-companion {command}" in out


def test_the_commands_in_the_readme_are_known_to_the_program():
    text = (Path(__file__).resolve().parents[1] / "README.md").read_text(encoding="utf-8")
    lines = re.findall(r"^\.venv(?:\\Scripts\\|/bin/)bias-companion (.+)$", text, re.M)
    assert len(lines) >= 10
    for line in lines:
        args = cli._parser().parse_args(shlex.split(line))  # ends the test when an option or command is wrong
        assert args.command != "list" or "#" not in args.search, f"{line}: cmd has no comments, so these are words to search for"


def test_get_saves_and_list_finds_it(run, tmp_path):
    code, out, err = run("get", "https://youtu.be/quick______", "private____")
    assert code == 1 and "This video is private." in err
    file = tmp_path / "songs" / "Other" / "Someone - From YouTube.m4a"
    assert file.is_file() and str(file) in out
    assert str(file) in run("list")[1]
    assert str(file) in run("list", "youtube", "SOMEONE")[1]
    assert run("list", "nobody")[1] == "Nothing found.\n"
    assert "private" in run("list", "--unsaved")[1]
    listed = json.loads(run("list", "--json")[1])
    assert {(job["status"], job["path"]) for job in listed} == {("done", str(file)), ("failed", None)}
    assert run("get", "quick______")[0] == 0  # saved before: nothing to do, and no error


def test_get_takes_ids_that_start_with_a_dash(run):
    code, out, _ = run("get", "-quick_____", "--audio", "opus")
    assert code == 0 and [job["video_id"] for job in json.loads(run("list", "--json")[1])] == ["-quick_____"]
    with pytest.raises(SystemExit):  # a mistyped option is still one
        run("get", "quick______", "--audoi", "mp3")


@pytest.mark.parametrize("command", [["serve", "--no-open"], ["get", "quick______"], ["doctor"]])
@pytest.mark.parametrize("where", ["file", "file/in/it", "drive"])
def test_a_folder_that_cannot_be_used_is_said_plainly(run, capsys, tmp_path, command, where):
    (tmp_path / "file").write_text("text")
    drive = next((f"{letter}:/" for letter in "QXYWVUT" if not Path(f"{letter}:/").exists()), None) if sys.platform == "win32" else None
    if where == "drive" and not drive:
        pytest.skip("no free drive letter")
    folder = f"{drive}songs" if where == "drive" else tmp_path / where
    code = cli.main([*command, "--library", str(folder)])
    out, err = capsys.readouterr()
    said = out if command == ["doctor"] else err
    assert code == 1 and ("is not there. Connect that drive" if where == "drive" else f"{tmp_path / 'file'} is a file, not a folder.") in said
    assert "Traceback" not in out + err and (tmp_path / "file").read_text() == "text"


def test_a_folder_that_windows_refuses_is_said_plainly(run, monkeypatch):
    def refused(*args, **more):
        raise PermissionError(13, "Access is denied", "D:/songs")
    monkeypatch.setattr(cli, "Queue", refused)
    code, _, err = run("get", "quick______")
    assert code == 1 and err == "D:/songs cannot be used: Access is denied.\n"


def test_get_refuses_what_is_not_youtube(run):
    code, _, err = run("get", "https://example.com/watch?v=quick______")
    assert code == 2 and "Not a YouTube video link" in err


def test_get_ends_when_youtube_limits_the_connection(run):
    code, _, err = run("get", "limit______", "quick______", "--at-once", "1")
    assert code == 1 and "YouTube is limiting this connection." in err and "2 not saved yet" in err
    assert run("get", "limit______", "quick______")[0] == 0  # the same command continues


def test_a_list_of_songs_in_use_is_said_plainly(run, tmp_path, until, monkeypatch):
    monkeypatch.setattr(jobs, "BUSY", 0.2)
    monkeypatch.setattr(jobs, "STORE_AGAIN", 0.1)
    file, answers = tmp_path / "songs" / ".bias-companion" / "library.sqlite3", []
    work = threading.Thread(target=lambda: answers.append(run("get", "slow_______")), daemon=True)
    work.start()
    until(lambda: list(file.parent.glob("partial/*/media.part")))
    other = sqlite3.connect(file, isolation_level=None)
    other.execute("BEGIN IMMEDIATE")
    work.join(15)
    code, _, err = answers[0]
    assert code == 1 and "Another program holds" in err and "1 not saved yet" in err
    code, _, err = run("get", "slow_______")
    assert code == 1 and "Another program holds" in err
    other.close()
    assert run("get", "slow_______")[0] == 0
    assert len(list((tmp_path / "songs" / "Other").iterdir())) == 1


def test_list_creates_nothing(run, tmp_path):
    code, out, _ = run("list")
    assert code == 0 and "Nothing saved" in out and not (tmp_path / "songs").exists()


def test_two_companions_on_one_library(run, tmp_path):
    queue = Queue(tmp_path / "songs", 1)
    try:
        code, _, err = run("get", "quick______")
        assert code == 1 and "Another companion" in err
        assert run("list")[0] == 0
    finally:
        queue.close()


def test_doctor(run, monkeypatch):
    code, out, _ = run("doctor")
    assert code == 0 and out.endswith("Ready.\n") and " free" in out
    monkeypatch.setattr(cli, "_newest", lambda: "2.0")
    monkeypatch.setattr(cli, "_ask_youtube", lambda: {"type": "error", "message": "YouTube refused the download.", "detail": "HTTP Error 403"})
    code, out, _ = run("doctor", "--online")
    assert code == 1 and "yt-dlp 2.0 is out" in out and "UPDATE" in out and out.endswith("Not ready.\n")


@pytest.mark.parametrize("family, address", [(socket.AF_INET, "127.0.0.1"), (socket.AF_INET6, "::1")])
def test_serve_says_when_the_port_is_taken(run, family, address):
    with socket.socket(family) as other:
        try:
            other.bind((address, 0))
        except OSError:
            pytest.skip("no IPv6 on this computer")
        other.listen()
        code, _, err = run("serve", "--no-open", "--port", str(other.getsockname()[1]))
    assert code == 1 and "Another program uses port" in err
