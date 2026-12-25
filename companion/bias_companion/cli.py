"""Run Bias Roulette on this computer, and save songs from it or from the command line."""

from __future__ import annotations

import argparse
import datetime as dt
import errno
import json
import sqlite3
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

from . import __version__, children, space
from .jobs import BadRequest, Busy, Queue, trouble
from .names import is_video_id, video_id
from .server import Companion
from .sitefiles import Site, find_site
from .toolcheck import check
from .worker import HEIGHTS

PORT = 5190  # fixed, because the browser keeps a separate collection for every port
LIBRARY = Path.home() / "Music" / "Bias Roulette"
NOTICE = ("YouTube's terms do not allow downloads unless the video's licence or its owner does. "
          "You are responsible for what you save.")
# "Caminandes 3: Llamigos" by the Blender Foundation, under a Creative Commons Attribution licence.
OPEN_FILM = "SkVqJ1SGeL0"
STAGES = {"starting": "starting", "checking": "checking", "downloading": "saving", "converting": "converting", "tagging": "tagging",
          "waiting": "trying again", "pacing": "waiting so that YouTube does not limit this connection",
          "storing": "waiting for the list of songs"}


def _tools(quiet: bool = False) -> tuple[dict, bool]:
    report = check()
    if not quiet:
        for name, label in (("yt_dlp", "yt-dlp"), ("yt_dlp_ejs", "yt-dlp-ejs"), ("ffmpeg", "ffmpeg"), ("ffprobe", "ffprobe"), ("js_runtime", "JavaScript")):
            print(f"  {label:<11} {report[name] or 'missing'}")
    for problem in report["problems"]:
        print(f"{'Problem' if problem['blocking'] else 'Note'}: {problem['text']}\n  {problem['fix']}", file=sys.stderr if quiet else sys.stdout)
    return report, any(problem["blocking"] for problem in report["problems"])


def _no_library(folder: Path) -> str | None:
    """Why nothing can be saved in this folder, when a look is enough to tell. Creates nothing."""
    there = next((one for one in (folder, *folder.parents) if one.exists()), None)
    if not there:
        return f"{folder.anchor} is not there. Connect that drive, or pass another --library."
    return None if there.is_dir() else f"{there} is a file, not a folder. Pass another --library."


def _dash_ids(argv: list[str]) -> list[str]:
    """Some video ids start with "-", which would be read as an option: `get` receives them as links."""
    if argv[:1] != ["get"]:
        return argv
    return [f"https://www.youtube.com/watch?v={one}" if one.startswith("-") and is_video_id(one) else one for one in argv]


def serve(args) -> int:
    site = Site(find_site(args.site))
    report, _ = _tools(quiet=True)
    queue = Queue(args.library, args.at_once)
    try:
        server = Companion(args.port, site, queue, report)
    except (OSError, OverflowError) as error:
        queue.close()
        if getattr(error, "errno", None) in (errno.EADDRINUSE, errno.EACCES):
            print(f"Another program uses port {args.port}. Stop it, or pass another --port. "
                  "Your collection in the game belongs to the port, so go back to this one later.", file=sys.stderr)
        else:
            print(f"Port {args.port} cannot be used: {error}", file=sys.stderr)
        return 1
    print(f"Bias Roulette with the companion is running. Open:\n  {server.link}\n\nSaved songs go to {queue.library}\n{NOTICE}\nPress Ctrl+C to stop.", flush=True)
    if not args.no_open:
        threading.Thread(target=webbrowser.open, args=[server.link], daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopping. Unfinished songs continue next time.")
    finally:
        queue.close()
        server.server_close()
    return 0


def _name(job: dict) -> str:
    return " - ".join(filter(None, [job["artist"], job["title"]])) or job["video_id"]


def _line(job: dict) -> str:
    if job["status"] != "running":
        return f"{job['status']:<11} {_name(job)}"
    share = f"{100 * job['downloaded'] / job['total']:3.0f}%" if job["stage"] == "downloading" and job["total"] else "    "
    speed = f"{space.size(job['speed'])}/s" if share.strip() and job["speed"] else ""
    return f"{STAGES.get(job['stage'], 'working'):<11} {share} {speed:>11}  {_name(job)}"


def get(args) -> int:
    ids = [(text, video_id(text)) for text in args.link]
    for text, found in ids:
        if not found:
            print(f"Not a YouTube video link: {text}", file=sys.stderr)
            return 2
    if _tools(quiet=True)[1]:
        return 1
    try:
        songs = Site(find_site(args.site)).songs  # the game's names for the songs it knows
    except FileNotFoundError:
        songs = {}
    print(NOTICE)
    # Only these songs: what waits in the game's queue is left for "serve".
    queue = Queue(args.library, args.at_once, own_only=True)
    kind, quality = ("video", str(args.video)) if args.video else ("audio", args.audio)
    try:
        mine = [queue.add(songs.get(found, {"video_id": found}), kind, quality)["id"] for found in dict.fromkeys(found for _, found in ids)]
        for one in mine:
            if queue.get(one)["status"] == "paused":
                queue.resume(one)
        shown, version = {}, -1
        while True:
            version = queue.wait(version, 1)
            hold = queue.hold
            jobs = [queue.get(one) for one in mine]
            for job in jobs:
                step = (job["status"], job["stage"], int(4 * job["downloaded"] / job["total"]) if job["total"] else 0)
                if job["status"] != "queued" and shown.get(job["id"]) != step:
                    shown[job["id"]] = step
                    if job["status"] == "done":
                        print(f"{'saved':<11} {queue.path(job['id'])}  ({space.size(job['bytes'])})", flush=True)
                    elif job["status"] == "failed":
                        print(f"{'failed':<11} {_name(job)}: {job['error']}" + (f"\n  {job['detail']}" if job["error_code"] == "unknown" else ""), file=sys.stderr, flush=True)
                    else:
                        print(_line(job), flush=True)
            if not any(job["status"] in ("queued", "running") for job in jobs):
                break
            if hold and not any(job["status"] == "running" and job["stage"] != "storing" for job in jobs):
                left = sum(job["status"] in ("queued", "running") for job in jobs)
                print(f"{hold['message']}\n{left} not saved yet. Run the same command again to continue.", file=sys.stderr)
                return 1
            time.sleep(0.1)
        return 0 if all(job["status"] == "done" for job in jobs) else 1
    except BadRequest as error:
        print(error, file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("Stopped. Run the same command again to continue.", file=sys.stderr)
        return 130
    finally:
        queue.close()


def show(args) -> int:
    if not (args.library / ".bias-companion").is_dir():
        print("[]" if args.json else f"Nothing saved in {args.library} yet.")
        return 0
    queue = Queue(args.library, 0)
    try:
        jobs = [] if args.search or args.unsaved else queue.list(0)
        jobs += queue.history(" ".join(args.search), "unsaved" if args.unsaved else "all", 0, args.limit)["jobs"]
        for job in jobs:
            job["path"] = str(queue.path(job["id"]) or "") or None
    finally:
        queue.close()
    if args.json:
        print(json.dumps(jobs, indent=2, ensure_ascii=False))
        return 0
    for job in jobs:
        day = f"{dt.datetime.fromtimestamp(job['finished_at']):%Y-%m-%d}" if job["finished_at"] else " " * 10
        form = job["quality"].upper() if job["kind"] == "audio" else f"{job['quality']}p"
        end = "file moved or deleted" if job["missing"] else job["path"] or job["error"] or ""
        print(f"{'saved' if job['status'] == 'done' else job['status']:<9} {day}  {form:<5}  {_name(job)}" + (f"\n{' ' * 29}{end}" if end else ""))
    if not jobs:
        print("Nothing found." if args.search or args.unsaved else f"Nothing saved in {args.library} yet.")
    return 0


def _newest() -> str | None:
    try:
        with urllib.request.urlopen("https://pypi.org/pypi/yt-dlp/json", timeout=10) as answer:
            return json.load(answer)["info"]["version"]
    except (OSError, ValueError, KeyError):
        return None


def _number(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split(".") if part.isdigit())


def _ask_youtube() -> dict:
    """Ask YouTube about one openly licensed film, the way a download would. Nothing is saved."""
    import tempfile

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        child = children.start({"video_id": OPEN_FILM, "kind": "audio", "quality": "m4a", "folder": folder, "check": True})
        last = children.CRASHED
        for event in children.events(child):
            if event["type"] != "stage":
                last = event
        return last


def doctor(args) -> int:
    print(f"bias-companion {__version__}, Python {sys.version.split()[0]}")
    report, blocked = _tools()
    refused = _no_library(args.library)
    if refused:
        print(f"Problem: {refused}")
    else:
        where = next(folder for folder in (args.library, *args.library.parents) if folder.is_dir())
        print(f"  {'folder':<11} {args.library}, {space.size(space.free(where))} free")
    if args.online and not blocked:
        newest = _newest()
        if newest and _number(newest) > _number(report["yt_dlp"]):
            print(f"Note: yt-dlp {newest} is out. To update:\n  {report['update']}")
        elif newest:
            print("  yt-dlp is the newest release")
        else:
            print("Note: PyPI could not be reached, so the newest yt-dlp version is not known.")
        answer = _ask_youtube()
        blocked = answer["type"] != "checked"
        print(f"Problem: {answer['message']}\n  {answer['detail']}\n  To update yt-dlp: {report['update']}" if blocked else "  YouTube answers, and offers a file to save")
    print("Not ready." if blocked or refused else "Ready.")
    return int(bool(blocked or refused))


def _parser() -> argparse.ArgumentParser:
    library = argparse.ArgumentParser(add_help=False)
    library.add_argument("--library", metavar="DIR", type=Path, default=LIBRARY, help=f"folder for saved songs (default: {LIBRARY})".replace("%", "%%"))
    saving = argparse.ArgumentParser(add_help=False)
    saving.add_argument("--site", metavar="DIR", help="the bias-roulette folder, when it is not found by itself")
    saving.add_argument("--at-once", type=int, choices=(1, 2, 3), default=2, help="how many songs to save at the same time (default: 2)")

    parser = argparse.ArgumentParser(
        prog="bias-companion", description=f"{__doc__}\n\n{NOTICE}", formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="start here:\n  bias-companion doctor     is everything installed?\n  bias-companion serve      open the game with a Save button\n\n"
               "bias-companion COMMAND --help shows an example of each command.")
    parser.add_argument("--version", action="version", version=__version__)
    commands = parser.add_subparsers(dest="command", metavar="COMMAND")

    def command(name: str, run, text: str, examples: str, *parents) -> argparse.ArgumentParser:
        one = commands.add_parser(name, parents=[*parents, library], help=text, description=text[0].upper() + text[1:] + ".",
                                  formatter_class=argparse.RawDescriptionHelpFormatter, epilog="examples:\n" + examples)
        one.set_defaults(run=run)
        return one

    one = command("serve", serve, "run the game with the companion",
                  "  bias-companion serve\n  bias-companion serve --library D:/Songs --at-once 1", saving)
    one.add_argument("--port", type=int, default=PORT, help=f"default: {PORT}. The browser keeps a separate collection for every port")
    one.add_argument("--no-open", action="store_true", help="do not open the browser")

    one = command("get", get, "save one or more YouTube videos",
                  f"  bias-companion get https://youtu.be/{OPEN_FILM}\n  bias-companion get {OPEN_FILM} --audio mp3\n  bias-companion get {OPEN_FILM} --video 1080\n\n"
                  "The example is an open film of the Blender Foundation (CC BY).\n"
                  "Exit code: 0 all saved, 1 something was not saved, 2 a link or option is wrong.", saving)
    one.add_argument("link", nargs="+", help="a YouTube link or video id")
    form = one.add_mutually_exclusive_group()
    form.add_argument("--audio", choices=("m4a", "opus", "mp3"), default="m4a", help="save the sound (default: m4a)")
    form.add_argument("--video", type=int, choices=HEIGHTS, help="save the video, up to this height")

    one = command("list", show, "show the queue and the history",
                  "  bias-companion list\n  bias-companion list blender llamigos\n  bias-companion list --unsaved\n  bias-companion list --json")
    one.add_argument("search", nargs="*", help="only finished songs whose title, artist, album, genre or year has these words")
    one.add_argument("--unsaved", action="store_true", help="only songs that failed or were cancelled, with the reason")
    one.add_argument("--limit", type=int, default=50, help="how many finished songs to show (default: 50)")
    one.add_argument("--json", action="store_true", help="print JSON for other programs")

    one = command("doctor", doctor, "check that everything a download needs is there",
                  "  bias-companion doctor\n  bias-companion doctor --online")
    one.add_argument("--online", action="store_true", help="also look for a newer yt-dlp and ask YouTube about one open film (nothing is saved)")
    return parser


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")  # a console that cannot show a letter must not end the program
    parser = _parser()
    args = parser.parse_args(_dash_ids(sys.argv[1:] if argv is None else argv))
    if not args.command:
        parser.print_help()
        return 0
    args.library = args.library.expanduser().absolute()
    try:
        refused = args.run in (serve, get) and _no_library(args.library)
        if refused:
            print(refused, file=sys.stderr)
            return 1
        return args.run(args)
    except sqlite3.Error as error:
        print(trouble(error), file=sys.stderr)
        return 1
    except Busy as error:
        print(error, file=sys.stderr)
        return 1
    except OSError as error:  # one of our own, in words, or the system's about a file or folder
        print(f"{error.filename or args.library} cannot be used: {error.strerror}." if error.strerror else error, file=sys.stderr)
        return 1
