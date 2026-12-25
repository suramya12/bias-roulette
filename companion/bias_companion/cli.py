"""bias-companion: run the game here, or save songs from the command line."""

from __future__ import annotations

import argparse
import sys
import threading
import time
import webbrowser
from pathlib import Path

from . import __version__
from .jobs import BadRequest, Busy, Queue
from .names import video_id
from .server import Companion
from .sitefiles import Site, find_site
from .toolcheck import check

PORT = 5190  # fixed, because the browser keeps a separate collection for every port
NOTICE = "Save only what you have the right to keep. YouTube's terms do not allow downloads without permission from YouTube or the owner."


def _tools(quiet: bool = False) -> tuple[dict, bool]:
    report = check()
    if not quiet:
        for name in ("yt_dlp", "yt_dlp_ejs", "ffmpeg", "ffprobe", "js_runtime"):
            print(f"  {name:<11} {report[name] or 'missing'}")
    for problem in report["problems"]:
        print(f"{'Problem' if problem['blocking'] else 'Note'}: {problem['text']}\n  {problem['fix']}")
    return report, any(problem["blocking"] for problem in report["problems"])


def serve(args) -> int:
    report, _ = _tools(quiet=True)
    site = Site(find_site(args.site))
    queue = Queue(args.library, args.at_once)
    try:
        server = Companion(args.port, site, queue, report)
    except OSError as error:
        queue.close()
        print(f"Port {args.port} is in use ({error.strerror}). Is the companion already running? Otherwise pass --port.", file=sys.stderr)
        return 1
    print(f"Bias Roulette with the companion is running. Open:\n  {server.link}\nSaved songs go to {queue.library}\n{NOTICE}\nPress Ctrl+C to stop.", flush=True)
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


def _line(job: dict) -> str:
    name = " - ".join(filter(None, [job["artist"], job["title"]])) or job["video_id"]
    if job["status"] != "running":
        return f"{job['status']:<10} {name}"
    share = f"{100 * job['downloaded'] / job['total']:3.0f}%" if job["total"] else "    "
    speed = f"{job['speed'] / 1e6:5.1f} MB/s" if job["speed"] else ""
    return f"{job['stage'] or 'running':<11} {share} {speed} {name}"


def get(args) -> int:
    ids = [(text, video_id(text)) for text in args.link]
    for text, found in ids:
        if not found:
            print(f"Not a YouTube video link: {text}", file=sys.stderr)
            return 2
    if _tools(quiet=True)[1]:
        return 1
    try:
        songs = Site(find_site(args.site)).songs
    except FileNotFoundError:
        songs = {}
    print(NOTICE)
    queue = Queue(args.library, args.at_once)
    kind, quality = ("video", str(args.video)) if args.video else ("audio", args.audio)
    try:
        mine = [queue.add(songs.get(found, {"video_id": found}), kind, quality)["id"] for _, found in ids]
        shown, version = {}, -1
        while True:
            version = queue.wait(version, 1)
            jobs = [queue.get(one) for one in mine]
            for job in jobs:
                line = _line(job)
                step = (job["status"], job["stage"], int(10 * job["downloaded"] / job["total"]) if job["total"] else 0)
                if shown.get(job["id"]) != step:
                    shown[job["id"]] = step
                    print(line, flush=True)
            if all(job["status"] not in ("queued", "running") for job in jobs):
                break
            time.sleep(0.1)
        for job in jobs:
            print(queue.path(job["id"]) if job["status"] == "done" else f"{job['video_id']}: {job['error']}" + (f"\n  {job['detail']}" if job["error_code"] == "unknown" else ""))
        return 0 if all(job["status"] == "done" for job in jobs) else 1
    except BadRequest as error:
        print(error, file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("Stopped. Run the same command again to continue.")
        return 130
    finally:
        queue.close()


def show(args) -> int:
    queue = Queue(args.library, 0)
    try:
        for job in queue.list(1000):
            print(_line(job) + (f"  ({job['file']})" if job["file"] else f"  {job['error']}" if job["error"] else ""))
    finally:
        queue.close()
    return 0


def doctor(args) -> int:
    print(f"bias-companion {__version__}, Python {sys.version.split()[0]}")
    blocked = _tools()[1]
    print("Not ready." if blocked else "Ready.")
    return int(blocked)


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="replace")  # a console that cannot show a letter must not end the program
    shared = argparse.ArgumentParser(add_help=False)
    shared.add_argument("--library", type=Path, default=Path.home() / "Music" / "Bias Roulette", help="folder for saved songs")
    shared.add_argument("--site", help="the bias-roulette folder, when it is not found by itself")
    shared.add_argument("--at-once", type=int, choices=(1, 2, 3), default=2, help="how many songs to save at the same time")
    parser = argparse.ArgumentParser(prog="bias-companion", description=__doc__)
    parser.add_argument("--version", action="version", version=__version__)
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("serve", parents=[shared], help="run the game with the companion")
    one.add_argument("--port", type=int, default=PORT)
    one.add_argument("--no-open", action="store_true", help="do not open the browser")
    one.set_defaults(run=serve)
    one = commands.add_parser("get", parents=[shared], help="save one or more YouTube videos")
    one.add_argument("link", nargs="+", help="a YouTube link or video id")
    one.add_argument("--audio", choices=("m4a", "opus", "mp3"), default="m4a")
    one.add_argument("--video", type=int, choices=(480, 720, 1080, 1440, 2160), help="save the video, up to this height")
    one.set_defaults(run=get)
    commands.add_parser("list", parents=[shared], help="show the queue and the history").set_defaults(run=show)
    commands.add_parser("doctor", help="check yt-dlp, ffmpeg and the JavaScript runtime").set_defaults(run=doctor)
    args = parser.parse_args(argv)
    try:
        return args.run(args)
    except (FileNotFoundError, Busy) as error:
        print(error, file=sys.stderr)
        return 1
