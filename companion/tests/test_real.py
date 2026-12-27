"""Real downloads, run by hand:  python -m pytest -m real

Only "Caminandes 3: Llamigos" by the Blender Foundation, and only while YouTube still lists it under
a Creative Commons licence. About 25 MB.
"""

import json
import subprocess

import pytest

from bias_companion.cli import OPEN_FILM
from bias_companion.jobs import Queue

pytestmark = pytest.mark.real


@pytest.fixture(scope="module", autouse=True)
def licence():
    from yt_dlp import YoutubeDL
    from bias_companion.toolcheck import js_runtimes
    with YoutubeDL({"quiet": True, "js_runtimes": js_runtimes()}) as ydl:
        info = ydl.extract_info(f"https://www.youtube.com/watch?v={OPEN_FILM}", download=False)
    if "Creative Commons" not in (info.get("license") or ""):
        pytest.skip("YouTube no longer lists the film under a Creative Commons licence")


@pytest.fixture
def queue(tmp_path):
    queue = Queue(tmp_path, 1)
    yield queue
    queue.close()


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(path)], capture_output=True, check=True, encoding="utf-8").stdout
    return json.loads(out)


@pytest.mark.parametrize("quality, codec", [("m4a", "aac"), ("mp3", "mp3"), ("opus", "opus")])
def test_audio_with_tags_and_cover(queue, until, quality, codec):
    job = queue.add({"video_id": OPEN_FILM, "title": "Llamigos", "artist": "Blender Foundation", "genre": "Pop"}, "audio", quality)
    until(lambda: queue.get(job["id"])["status"] in ("done", "failed"), 120)
    assert queue.get(job["id"])["error"] is None
    file = probe(queue.path(job["id"]))
    assert [stream["codec_name"] for stream in file["streams"]][0] == codec and len(file["streams"]) == 2
    assert 145 < float(file["format"]["duration"]) < 155
    # Opus keeps its tags on the sound itself, and the cover has a comment of its own.
    tags = {(key.lower(), value) for holder in (file["format"], *file["streams"]) for key, value in holder.get("tags", {}).items()}
    assert {("title", "Llamigos"), ("artist", "Blender Foundation"), ("genre", "Pop"), ("date", "2016")} <= tags
    assert any(OPEN_FILM in value for _, value in tags)


def test_video_paused_halfway_goes_on_without_asking_again(queue, until):
    job = queue.add({"video_id": OPEN_FILM, "title": "Llamigos"}, "video", "720")
    until(lambda: queue.get(job["id"])["downloaded"] > 500_000, 60)
    queue.pause(job["id"])
    until(lambda: queue.get(job["id"])["status"] == "paused", 15)
    answer = queue.private / "partial" / str(job["id"]) / "youtube.json"
    asked = answer.stat().st_mtime_ns
    queue.resume(job["id"])
    until(lambda: queue.get(job["id"])["stage"] == "downloading", 15)
    assert answer.stat().st_mtime_ns == asked
    until(lambda: queue.get(job["id"])["status"] in ("done", "failed"), 120)
    file = probe(queue.path(job["id"]))
    assert max(stream.get("height", 0) for stream in file["streams"] if stream["codec_name"] == "h264") == 720
