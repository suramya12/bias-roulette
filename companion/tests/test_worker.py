import pytest

from bias_companion.worker import explain, options, tags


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
