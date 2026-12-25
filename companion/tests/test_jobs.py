import pytest

from bias_companion.jobs import BadRequest, Busy


def song(name, **more):
    return {"video_id": name.ljust(11, "_"), "title": f"T {name}", "artist": "A/B", "genre": "Pop", **more}


def status(queue, job):
    return queue.get(job["id"])["status"]


def test_saves_under_the_games_names_and_leaves_nothing_behind(make_queue, until):
    queue = make_queue()
    job = queue.add(song("quick"))
    until(lambda: status(queue, job) == "done")
    assert queue.path(job["id"]) == queue.library / "Pop" / "A-B - T quick.m4a"
    assert queue.path(job["id"]).read_bytes() == b"sound"
    assert not list((queue.private / "partial").iterdir())
    assert queue.add(song("quick"))["already"]
    queue.path(job["id"]).unlink()
    assert "already" not in queue.add(song("quick"))


def test_a_link_without_names_uses_youtubes(make_queue, until):
    queue = make_queue()
    job = queue.add({"video_id": "quick______"})
    until(lambda: status(queue, job) == "done")
    assert queue.path(job["id"]).relative_to(queue.library).as_posix() == "Other/Someone - From YouTube.m4a"


def test_two_songs_with_one_name_are_both_kept(make_queue, until):
    queue = make_queue(1)
    first, second = queue.add(song("quick")), queue.add(song("quick") | {"video_id": "_____quick_"})
    until(lambda: status(queue, first) == status(queue, second) == "done")
    assert queue.path(first["id"]) != queue.path(second["id"])


def test_pause_keeps_the_data_and_resume_continues(make_queue, until):
    queue = make_queue()
    job = queue.add(song("slow"))
    until(lambda: queue.get(job["id"])["downloaded"] > 5)
    queue.pause(job["id"])
    until(lambda: status(queue, job) == "paused")
    kept = int((queue.private / "partial" / str(job["id"]) / "media.part").read_text())
    assert kept > 4
    queue.resume(job["id"])
    until(lambda: queue.get(job["id"])["stage"] == "downloading" and queue.get(job["id"])["downloaded"])
    assert queue.get(job["id"])["downloaded"] >= kept
    until(lambda: status(queue, job) == "done")


def test_cancel_removes_the_data(make_queue, until):
    queue = make_queue(1)
    running, waiting = queue.add(song("slow")), queue.add(song("later"))
    until(lambda: queue.get(running["id"])["downloaded"])
    queue.cancel(waiting["id"])
    assert status(queue, waiting) == "cancelled"
    queue.cancel(running["id"])
    until(lambda: status(queue, running) == "cancelled")
    assert not (queue.private / "partial" / str(running["id"])).exists()
    with pytest.raises(BadRequest):
        queue.pause(running["id"])


def test_a_worker_that_ignores_stop_is_ended(make_queue, until):
    queue = make_queue()
    job = queue.add(song("deaf"))
    until(lambda: job["id"] in queue.children)
    queue.cancel(job["id"])
    until(lambda: status(queue, job) == "cancelled", 8)


@pytest.mark.parametrize("name, result, tries", [("flaky", "done", 2), ("private", "failed", 1), ("offline", "failed", 3), ("crash", "failed", 3)])
def test_failures_end(make_queue, until, name, result, tries):
    queue = make_queue()
    job = queue.add(song(name))
    until(lambda: status(queue, job) == result)
    if result == "failed":
        assert queue.get(job["id"])["error"]
        assert (queue.private / "partial" / str(job["id"]) / "tries").read_text() == str(tries)
        assert status(queue, {"id": queue.retry(job["id"])["id"]}) in ("queued", "running")


def test_the_queue_survives_a_restart(make_queue, until):
    queue = make_queue(1)
    first, second = queue.add(song("slow")), queue.add(song("quick"))
    until(lambda: queue.get(first["id"])["downloaded"])
    queue.close()
    again = make_queue(1)
    until(lambda: status(again, first) == status(again, second) == "done")


def test_one_library_has_one_companion(make_queue):
    make_queue()
    with pytest.raises(Busy):
        make_queue()
    make_queue(workers=0)  # only looking is fine


@pytest.mark.parametrize("bad", [("audio", "wav"), ("video", "m4a"), ("exec", "m4a"), ("video", "bestvideo")])
def test_unknown_formats_are_refused(make_queue, bad):
    with pytest.raises(BadRequest):
        make_queue().add(song("quick"), *bad)
