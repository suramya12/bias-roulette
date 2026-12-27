import json
import sqlite3
import time
from contextlib import contextmanager

import pytest

from bias_companion import jobs as jobs_module
from bias_companion import space
from bias_companion.jobs import BadRequest, Busy


def song(name, **more):
    return {"video_id": name.ljust(11, "_"), "title": f"T {name}", "artist": "A/B", "genre": "Pop", **more}


def status(queue, job):
    return queue.get(job["id"])["status"]


def unfinished(queue):
    """What is left in the folder of downloads under way. A job cancelled before it began has never made the folder."""
    folder = queue.private / "partial"
    return list(folder.iterdir()) if folder.is_dir() else []


def test_saves_under_the_games_names_and_leaves_nothing_behind(make_queue, until):
    queue = make_queue()
    job = queue.add(song("quick"))
    until(lambda: status(queue, job) == "done")
    assert queue.path(job["id"]) == queue.library / "Pop" / "A-B - T quick.m4a"
    assert queue.path(job["id"]).read_bytes() == b"sound"
    assert not unfinished(queue)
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
    until(lambda: queue.get(job["id"])["downloaded"] > 500_000)
    queue.pause(job["id"])
    until(lambda: status(queue, job) == "paused")
    kept = int((queue.private / "partial" / str(job["id"]) / "media.part").read_text())
    assert kept > 4
    queue.resume(job["id"])
    until(lambda: queue.get(job["id"])["stage"] == "downloading" and queue.get(job["id"])["downloaded"])
    assert queue.get(job["id"])["downloaded"] >= kept * 100_000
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


def names(queue, open_only=True):
    return [job["title"].removeprefix("T ") for job in queue.list(0 if open_only else 99)]


def diary(queue):
    lines = [line.split() for part in (queue.private / "diary").iterdir() for line in part.read_text().splitlines()]
    return sorted(((float(when), what, name) for when, what, name in lines), key=lambda entry: entry[0])


def test_the_next_song_is_checked_while_the_current_one_saves(make_queue, until):
    queue = make_queue(1)
    jobs = [queue.add(song(name)) for name in ("long", "wait-a", "wait-b")]
    until(lambda: all(status(queue, job) == "done" for job in jobs))
    book = diary(queue)
    at = {(what, name): when for when, what, name in book}
    assert at["checked", "wait-a"] < at["done", "long"] < at["download", "wait-a"]
    assert sorted(name for _, what, name in book if what == "check") == ["long", "wait-a", "wait-b"]  # each one once


def test_a_song_that_cannot_be_saved_is_found_early(make_queue, until):
    queue = make_queue(1)
    slow, private = queue.add(song("slow")), queue.add(song("private"))
    until(lambda: status(queue, private) == "failed")
    assert status(queue, slow) == "running"
    assert queue.get(private["id"])["error"] == "This video is private."


def test_resuming_does_not_ask_youtube_again(make_queue, until):
    queue = make_queue()
    job = queue.add(song("slow"))
    until(lambda: queue.get(job["id"])["downloaded"])
    queue.pause(job["id"])
    until(lambda: status(queue, job) == "paused")
    queue.resume(job["id"])
    stages = []
    until(lambda: stages.append(queue.get(job["id"]).get("stage")) or status(queue, job) == "done")
    assert "checking" not in stages, "and the page does not say so either"
    assert [what for _, what, _ in diary(queue)] == ["check", "checked", "download", "download", "done"]


def test_cancelling_a_song_during_its_early_check_leaves_nothing(make_queue, until):
    queue = make_queue(1)
    queue.add(song("slow"))
    ahead = queue.add(song("wait"))
    until(lambda: ahead["id"] in queue.children)
    queue.cancel(ahead["id"])
    assert status(queue, ahead) == "cancelled"
    until(lambda: not queue.checking and not (queue.private / "partial" / str(ahead["id"])).exists())


def test_the_order_can_change(make_queue):
    queue = make_queue(0)
    jobs = {name: queue.add(song(name))["id"] for name in "abcd"}
    for name, to, order in [("c", "first", "cabd"), ("c", "up", "cabd"), ("a", "down", "cbad"), ("d", "up", "cbda"), ("c", "last", "bdac"), ("c", "down", "bdac"), ("b", "first", "bdac")]:
        queue.move(jobs[name], to)
        assert "".join(names(queue)) == order
    with pytest.raises(BadRequest):
        queue.move(jobs["a"], "sideways")


def test_a_moved_song_is_saved_first(make_queue, until):
    queue = make_queue(1)
    first = queue.add(song("slow"))
    until(lambda: status(queue, first) == "running")
    jobs = [queue.add(song(name)) for name in ("quick1", "quick2", "quick3")]
    queue.move(jobs[2]["id"], "first")
    with pytest.raises(BadRequest):
        queue.move(first["id"], "last")
    until(lambda: all(status(queue, job) == "done" for job in jobs))
    assert [name for _, what, name in diary(queue) if what == "done"] == ["slow", "quick3", "quick1", "quick2"]


def test_when_youtube_limits_the_connection_the_queue_waits_for_the_user(make_queue, until):
    queue = make_queue(1)
    limited, others = queue.add(song("limit")), [queue.add(song(f"quick{n}")) for n in range(3)]
    until(lambda: queue.hold)
    assert queue.hold["code"] == "limit" and queue.hold["message"]
    until(lambda: not queue.checking)
    assert [status(queue, job) for job in (limited, *others)] == ["queued"] * 4
    queue.go_on()
    until(lambda: all(status(queue, job) == "done" for job in (limited, *others)))


def test_three_failures_in_a_row_stop_the_queue(make_queue, until):
    queue = make_queue(1)
    lost = [queue.add(song(f"offline{n}")) for n in range(3)]
    rest = queue.add(song("quick"))
    until(lambda: queue.hold, 30)
    assert "3 songs in a row" in queue.hold["message"]
    assert [status(queue, job) for job in lost] == ["failed"] * 3 and status(queue, rest) == "queued"
    assert queue.go_on() == {"hold": None}
    until(lambda: status(queue, rest) == "done")
    assert queue.retry_all() == {"queued": 3}
    assert names(queue)[-1] == "offline2"


def test_failures_that_are_not_in_a_row_do_not_stop_the_queue(make_queue, until):
    queue = make_queue(1)
    jobs = [queue.add(song(name)) for name in ("offline0", "private0", "offline1", "private1", "offline2", "quick")]
    until(lambda: status(queue, jobs[-1]) == "done", 30)
    assert not queue.hold and [status(queue, job) for job in jobs[:-1]] == ["failed"] * 5


def test_a_hold_reaches_a_song_that_waits_for_its_turn_to_ask(make_queue, until, monkeypatch):
    monkeypatch.setattr(jobs_module, "PACE", 600)  # its turn comes when this test says so, however busy the computer is
    monkeypatch.setattr(jobs_module, "BURST", 1)
    queue = make_queue(2)
    first = queue.add(song("slow"))
    until(lambda: queue.get(first["id"])["downloaded"])  # it has had its turn: of two songs added at once, either may ask first
    second = queue.add(song("quick"))
    until(lambda: queue.get(second["id"]).get("stage") == "pacing")
    with queue.changed:
        queue._hold({"code": "limit", "message": "YouTube is limiting this connection."})
    until(lambda: status(queue, second) == "queued")
    until(lambda: status(queue, first) == "done")  # what is being downloaded already ends as usual
    with queue.changed:
        queue.paced = time.monotonic()  # the turn it waited for is here
        queue.changed.notify_all()
    time.sleep(0.5)
    assert not [name for _, _, name in diary(queue) if name == "quick"], "YouTube is left alone"
    queue.go_on()
    until(lambda: status(queue, second) == "done")


def test_a_hold_reaches_a_song_that_waits_for_its_next_try(make_queue, until, monkeypatch):
    monkeypatch.setattr(jobs_module, "RETRY_WAITS", (1, 1))
    queue = make_queue(2)
    job = queue.add(song("flaky"))
    until(lambda: queue.get(job["id"]).get("stage") == "waiting")
    with queue.changed:
        queue._hold({"code": "space", "message": "The drive is full."})
    until(lambda: status(queue, job) == "queued")
    time.sleep(1.2)
    assert len(diary(queue)) == 1 and status(queue, job) == "queued"
    queue.go_on()
    until(lambda: status(queue, job) == "done")


def test_private_videos_do_not_stop_the_queue(make_queue, until):
    queue = make_queue(1)
    jobs = [queue.add(song(f"private{n}")) for n in range(4)] + [queue.add(song("quick"))]
    until(lambda: status(queue, jobs[-1]) == "done")
    assert not queue.hold


def test_pausing_the_queue_survives_a_restart(make_queue, until):
    queue = make_queue(1)
    job, later = queue.add(song("slow")), queue.add(song("quick"))
    until(lambda: queue.get(job["id"])["downloaded"] > 300_000)
    queue.pause_all()
    until(lambda: status(queue, job) == "queued")
    assert names(queue) == ["slow", "quick"]
    queue.close()
    again = make_queue(1)
    assert again.hold["code"] == "paused" and status(again, job) == "queued"
    again.go_on()
    until(lambda: status(again, job) == status(again, later) == "done")
    again.close()
    assert make_queue(1).hold is None


@pytest.mark.parametrize("code", ["limit", "bot-check"])
def test_a_hold_by_youtube_survives_a_restart(make_queue, until, code):
    queue = make_queue(1)
    limited, later = queue.add(song(code)), queue.add(song("quick"))
    until(lambda: queue.hold)
    queue.pause_all()  # the reason that matters more stays
    queue.close()
    again = make_queue(1)
    assert again.hold["code"] == code and again.hold["message"] == queue.hold["message"]
    assert abs(time.time() - again.hold["since"]) < 60
    asked = len(diary(again))
    time.sleep(0.5)
    assert [status(again, job) for job in (limited, later)] == ["queued"] * 2 and len(diary(again)) == asked, "YouTube is left alone"
    again.go_on()
    until(lambda: status(again, limited) == status(again, later) == "done")
    again.close()
    assert make_queue(1).hold is None


def test_a_hold_by_youtube_ends_with_its_time(make_queue, until):
    queue = make_queue(1)
    limited = queue.add(song("limit"))
    until(lambda: queue.hold)
    queue.close()
    file = sqlite3.connect(queue.private / "library.sqlite3")
    hold = json.loads(file.execute("SELECT value FROM settings WHERE name = 'hold'").fetchone()[0])
    file.execute("UPDATE settings SET value = ? WHERE name = 'hold'", (json.dumps(hold | {"since": hold["since"] - 3700}),))
    file.commit()
    file.close()
    again = make_queue(1)
    assert again.hold is None
    until(lambda: status(again, limited) == "done")


@contextmanager
def locked(queue):
    """Another program writes to the list of songs and takes its time."""
    other = sqlite3.connect(queue.private / "library.sqlite3", isolation_level=None)
    other.execute("BEGIN IMMEDIATE")
    try:
        yield
    finally:
        other.close()


class Broken:
    """The queue's database, refusing every statement that holds one of these words."""

    def __init__(self, db, *words):
        self.db, self.words, self.refused = db, words, 0

    def execute(self, sql, *args):
        if any(word in sql for word in self.words):
            self.refused += 1
            raise sqlite3.OperationalError("database or disk is full")
        return self.db.execute(sql, *args)

    def __getattr__(self, name):
        return getattr(self.db, name)


def files(queue):
    return sorted(file.name for file in (queue.library / "Pop").glob("*"))


def test_a_list_that_cannot_be_written_holds_the_queue(make_queue, until):
    queue = make_queue(2)
    jobs = [queue.add(song(name)) for name in ("slow1", "slow2", "quick1", "quick2")]
    until(lambda: all(queue.get(job["id"])["downloaded"] for job in jobs[:2]))
    with locked(queue):
        until(lambda: queue.hold and all(job["stage"] == "storing" for job in queue.running()))
        assert queue.hold["code"] == "database" and "Another program holds" in queue.hold["message"]
        assert not files(queue), "nothing the list does not know about"
        with pytest.raises(sqlite3.OperationalError):
            queue.go_on()
        assert queue.hold and all(thread.is_alive() for thread in queue.threads)
    until(lambda: status(queue, jobs[0]) == status(queue, jobs[1]) == "done")  # stored without a click
    assert status(queue, jobs[2]) == "queued" and queue.hold
    queue.go_on()
    until(lambda: all(status(queue, job) == "done" for job in jobs))
    assert len(files(queue)) == 4


def test_cancel_works_while_the_list_cannot_be_written(make_queue, until):
    queue = make_queue(1)
    job = queue.add(song("slow"))
    until(lambda: queue.get(job["id"])["downloaded"])
    with locked(queue):
        until(lambda: queue.get(job["id"])["stage"] == "storing")
        queue.cancel(job["id"])
    until(lambda: status(queue, job) == "cancelled")
    assert not files(queue) and not unfinished(queue)


@pytest.mark.parametrize("words", [["BEGIN"], ["COMMIT"], ["UPDATE jobs"], ["status = 'queued'"], ["SELECT * FROM jobs WHERE id"], ["COUNT(*)"]], ids=str)
def test_no_database_error_ends_a_thread(make_queue, until, words):
    queue = make_queue(1)
    queue.pause_all()
    jobs = [queue.add(song(name)) for name in ("slow", "private", "quick")]
    queue.db = Broken(queue.db, *words)
    with queue.changed:  # as if the user had continued just before
        queue.hold = None
        queue.changed.notify_all()
    until(lambda: queue.db.refused and queue.hold)
    assert queue.hold["code"] == "database" and "The drive is full" in queue.hold["message"]
    time.sleep(0.3)
    assert all(thread.is_alive() for thread in queue.threads)
    assert queue.db.refused < 20, "it does not spin"
    assert not files(queue)
    queue.db.words = ()
    queue.go_on()
    until(lambda: [status(queue, job) for job in jobs] == ["done", "failed", "done"])
    assert len(files(queue)) == 2


def test_a_drive_that_fills_up_at_the_last_moment_does_not_double_a_song(make_queue, until):
    queue = make_queue(1)
    job = queue.add(song("slow"))
    until(lambda: queue.get(job["id"])["downloaded"])
    queue.db = Broken(queue.db, "COMMIT")  # the file is in its place by then
    until(lambda: queue.hold)
    assert not files(queue)
    queue.close()
    again = make_queue(1)
    until(lambda: status(again, job) == "done")
    assert files(again) == ["A-B - T slow.m4a"]


def test_an_early_look_that_cannot_be_stored_keeps_the_thread(make_queue, until):
    queue = make_queue(1)
    slow = queue.add(song("long"))
    until(lambda: status(queue, slow) == "running")
    queue.db = Broken(queue.db, "error_code = ?")
    private = queue.add(song("private"))
    until(lambda: queue.hold)
    assert queue.hold["code"] == "database" and status(queue, private) == "queued"
    assert all(thread.is_alive() for thread in queue.threads) and not queue.checking
    queue.db.words = ()
    queue.go_on()
    until(lambda: status(queue, private) == "failed" and status(queue, slow) == "done")


def test_cancelling_everything(make_queue, until):
    queue = make_queue(1)
    jobs = [queue.add(song(name)) for name in ("slow", "quick1", "quick2")]
    until(lambda: status(queue, jobs[0]) == "running")
    assert queue.cancel_all() == {"cancelled": 3}
    until(lambda: all(status(queue, job) == "cancelled" for job in jobs))
    until(lambda: not unfinished(queue))


def test_a_full_drive_is_noticed_before_anything_is_queued(make_queue, monkeypatch):
    queue = make_queue(0)
    monkeypatch.setattr(space, "free", lambda folder: 700_000_000)
    with pytest.raises(BadRequest, match="200 songs need about 800 MB, and only 700 MB is free. 300 MB always stay free on the drive."):
        queue.add_many([song(f"s{n}") for n in range(200)])
    assert not queue.list()
    assert queue.add_many([song(f"s{n}") for n in range(50)])["added"] == 50
    with pytest.raises(BadRequest, match="with what is already queued"):
        queue.add_many([song(f"t{n}") for n in range(60)])


def test_estimates_learn_from_what_was_saved(make_queue, until):
    queue = make_queue()
    assert queue.overview()["sizes"]["audio:m4a"] == 4_000_000
    jobs = [queue.add(song(f"quick{n}")) for n in range(3)]
    until(lambda: all(status(queue, job) == "done" for job in jobs))
    assert queue.overview()["sizes"]["audio:m4a"] == len(b"sound")


def test_a_failed_song_leaves_one_folder_however_often_it_is_tried(make_queue, until):
    queue = make_queue(1)
    folders = lambda: sorted(folder.name for folder in (queue.private / "partial").iterdir())  # noqa: E731
    for _ in range(3):
        job = queue.add(song("offline"))
        until(lambda: status(queue, job) == "failed")
    assert folders() == [str(job["id"])]
    done = queue.add(song("quick"))
    until(lambda: status(queue, done) == "done")
    queue.close()
    partial = queue.private / "partial"
    for name in (str(done["id"]), "999", "notes"):  # left behind by an older version, by a crash, and by somebody else
        (partial / name).mkdir()
    queue = make_queue(1)
    assert folders() == [str(job["id"]), "notes"]


def test_a_batch_is_what_was_queued_since_the_queue_was_empty(make_queue, until):
    queue = make_queue(1)
    batch = lambda: {key: value for key, value in queue.overview()["batch"].items() if key != "since"}  # noqa: E731
    assert queue.overview()["batch"] == {"since": None, "saved": 0, "failed": 0}
    queue.add_many([song(name) for name in ("quick0", "private", "slow")])
    until(lambda: batch() == {"saved": 1, "failed": 1})
    since = queue.overview()["batch"]["since"]
    late = queue.add(song("quick1"))  # joins the batch that is on its way
    until(lambda: status(queue, late) == "done")
    assert queue.overview()["batch"] == {"since": since, "saved": 3, "failed": 1}
    queue.add(song("quick1"))  # saved already: nothing begins
    assert queue.overview()["batch"]["since"] == since
    queue.close()
    queue = make_queue(1)
    assert queue.overview()["batch"] == {"since": since, "saved": 3, "failed": 1}
    queue.add(song("slow2"))
    assert batch() == {"saved": 0, "failed": 0} and queue.overview()["batch"]["since"] > since


def test_adding_many_counts_new_and_known_songs(make_queue, until):
    queue = make_queue()
    until(lambda: status(queue, queue.add(song("quick1"))) == "done")
    answer = queue.add_many([song("quick2"), song("quick1"), song("quick2"), song("quick3")])
    assert (answer["added"], answer["already"]) == (2, 1)
    assert [job["title"] for job in answer["jobs"]] == ["T quick2", "T quick1", "T quick3"]
    assert [job.get("already") for job in answer["jobs"]] == [None, True, None]


def test_the_history_can_be_searched(make_queue, until):
    queue = make_queue()
    jobs = [queue.add(song("quick1", title="Déjà Vu", artist="Beyoncé", year="2006")), queue.add(song("quick2", title="봄날", artist="방탄소년단")),
            queue.add(song("private", title="Hidden", artist="Beyoncé"))]
    until(lambda: all(status(queue, job) in ("done", "failed") for job in jobs))

    def found(*args):
        return sorted(job["title"] for job in queue.history(*args)["jobs"])
    assert found("beyonce") == ["Déjà Vu", "Hidden"]
    assert found("DEJA beyonce 2006") == found("beyonce", "saved") == ["Déjà Vu"]
    assert found("봄날") == ["봄날"]
    assert found("100%") == found("' OR 1") == []
    assert found("", "unsaved") == ["Hidden"]
    page = queue.history("", "all", 1, 1)
    assert len(page["jobs"]) == 1 and page["more"]
    with pytest.raises(BadRequest):
        queue.history("", "nothing")


def test_a_deleted_file_can_be_saved_again_and_a_dead_entry_removed(make_queue, until):
    queue = make_queue()
    job, private = queue.add(song("quick")), queue.add(song("private"))
    until(lambda: status(queue, job) == "done" and status(queue, private) == "failed")
    for refuse in (queue.retry, queue.forget):
        with pytest.raises(BadRequest):
            refuse(job["id"])
    queue.path(job["id"]).unlink()
    assert queue.get(job["id"])["missing"]
    queue.retry(job["id"])
    until(lambda: status(queue, job) == "done")
    assert not queue.get(job["id"])["missing"]
    queue.forget(private["id"])
    assert queue.get(private["id"]) is None


def test_the_command_line_leaves_the_games_queue_alone(make_queue, until):
    game = make_queue(1)
    game.pause_all()
    waiting = game.add(song("quick1"))
    game.close()
    queue = make_queue(1, own_only=True)
    mine = queue.add(song("quick2"))
    until(lambda: status(queue, mine) == "done")
    assert status(queue, waiting) == "queued"


def test_one_song_in_many_forms_never_overwrites_a_file(make_queue, until):
    queue = make_queue(2)
    jobs = [queue.add(song("quick"), "audio", "m4a"), *(queue.add(song("quick"), "video", height) for height in ("480", "720", "1080"))]
    until(lambda: all(status(queue, job) == "done" for job in jobs))
    assert len({queue.path(job["id"]) for job in jobs}) == 4
    assert any(queue.path(job["id"]).stem.endswith("p)") for job in jobs)


def test_the_pace_stays_below_what_youtube_refuses(make_queue, until, monkeypatch):
    monkeypatch.setattr(jobs_module, "PACE", 0.4)
    monkeypatch.setattr(jobs_module, "BURST", 2)
    queue = make_queue(2)
    added = [queue.add(song(f"quick{n}")) for n in range(5)]
    until(lambda: any(job["stage"] == "pacing" for job in queue.running()))
    until(lambda: all(status(queue, job) == "done" for job in added))
    checks = [when for when, what, _ in diary(queue) if what == "check"]
    assert len(checks) == 5 and checks[-1] - checks[0] > 0.9  # two at once, then one every 0.4 s


def test_two_hundred_songs(make_queue, until, slack):
    queue = make_queue(3)
    start = time.monotonic()
    assert queue.add_many([song(f"quick{n}") for n in range(200)])["added"] == 200
    assert time.monotonic() - start < 2 * slack
    until(lambda: queue.overview()["saved"] == 200, 120)
    assert len(list((queue.library / "Pop").iterdir())) == 200
    assert queue.overview()["open"] == 0 and not unfinished(queue)
