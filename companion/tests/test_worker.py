import os
import time

import pytest

from bias_companion import space, worker
from bias_companion.worker import NoRoom, checked, explain, need_room, options, tags


@pytest.mark.parametrize("text, code, retry", [
    ("ERROR: [youtube] x: Private video. Sign in", "private", False),
    ("Sign in to confirm you're not a bot", "bot-check", False),
    ("Sign in to confirm your age. This video", "age", False),
    ("The uploader has not made this video available in your country", "region", False),
    ("unable to download video data: HTTP Error 403: Forbidden", "refused", True),
    ("<urlopen error [Errno 11001] getaddrinfo failed>", "network", True),
    ("Video unavailable. This video has been removed by the uploader", "gone", False),
    ("[youtube] AAAAAAAAAAA: This video is unavailable", "gone", False),
    ("Requested format is not available", "format", False),
    ("something new", "unknown", False),
    ("This content isn't available, try again later. The current session has been rate-limited by YouTube for up to an hour.", "limit", False),
    ("Sign in to confirm you\u2019re not a bot. Use --cookies-from-browser", "bot-check", False),
    ("Please wait. YouTube is requiring a captcha challenge before playback", "bot-check", False),
    ("Join this channel to get access to members-only content like this video", "members", False),
    ("This video is DRM protected", "drm", False),
    ("[Errno 28] No space left on device", "space", False),
    ("\x1b[0;31mERROR:\x1b[0m [WinError 5] Access is denied: 'x'", "write", False),
    ("Postprocessing: Conversion failed!", "convert", False),
    ("unable to download video data: <urlopen error timed out>", "network", True),
])
def test_errors_are_explained(text, code, retry):
    answer = explain(text)
    assert (answer["code"], answer["retry"]) == (code, retry)


def test_the_games_names_win():
    info = {"title": "[MV] A - B (Official)", "channel": "Label", "upload_date": "20200102"}
    game = tags({"video_id": "x", "title": "B", "artist": "A", "genre": "K-Pop"}, info)
    assert (game["meta_title"], game["meta_artist"], game["meta_date"]) == ("B", "A", "2020")
    assert tags({"video_id": "x"}, info)["meta_artist"] == "Label"


def test_never_reads_browser_cookies(tmp_path):
    for job in ({"kind": "audio", "quality": "mp3"}, {"kind": "video", "quality": "1080"}):
        made = options(job, tmp_path, {}, None, None)
        assert not {"cookiesfrombrowser", "cookiefile", "username"} & set(made)


def test_no_message_sends_the_user_to_cookies_or_a_sign_in():
    for _, _, message, _ in worker.ERRORS:
        assert "cookie" not in message.lower()


def test_room_is_checked_before_the_first_byte(tmp_path, monkeypatch):
    monkeypatch.setattr(space, "free", lambda folder: 1_000_000_000)
    need_room({"title": "Film", "filesize": 300_000_000}, tmp_path)
    need_room({"title": "Size not known"}, tmp_path)
    with pytest.raises(NoRoom, match="“Film” needs about 1.0 GB while it is saved, and only 1.0 GB is free"):
        need_room({"title": "Film", "requested_formats": [{"filesize": 400_000_000}, {"filesize_approx": 100_000_000.5}]}, tmp_path)


def test_youtubes_answer_is_used_for_three_hours(tmp_path):
    assert not checked(tmp_path)
    answer = tmp_path / worker.ANSWER
    answer.write_text("{}")
    assert checked(tmp_path)
    os.utime(answer, (time.time() - worker.ANSWER_AGE - 5,) * 2)
    assert not checked(tmp_path)
