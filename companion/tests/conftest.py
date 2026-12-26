import os
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bias_companion import children, jobs  # noqa: E402

# A slow machine alone must not fail a test: on GitHub, where CI is set, every wait may take three times as long.
# The browser tests have the same rule in tests/slack.mjs.
SLACK = float(os.environ.get("TIME_FACTOR") or (3 if os.environ.get("CI") else 1))
FAKE = [sys.executable, str(Path(__file__).with_name("fake_worker.py"))]


@pytest.fixture
def make_queue(tmp_path, monkeypatch):
    """Queues that run the fake worker, retry fast, and are closed after the test."""
    monkeypatch.setattr(jobs, "RETRY_WAITS", (0.05, 0.05))
    monkeypatch.setattr(children, "STOP_GRACE", 0.5)
    monkeypatch.setattr(jobs, "PACE", 0)
    monkeypatch.setattr(jobs, "BUSY", 0.2)
    monkeypatch.setattr(jobs, "STORE_AGAIN", 0.1)
    opened = []

    def make(workers=2, library=tmp_path / "library", **more):
        opened.append(jobs.Queue(library, workers, FAKE, **more))
        return opened[-1]

    yield make
    for queue in opened:
        if not queue.closing:
            queue.close()


@pytest.fixture
def slack():
    """How many times as long as here something may take."""
    return SLACK


@pytest.fixture
def until():
    def wait(check, timeout=15):
        end = time.monotonic() + timeout * SLACK
        while time.monotonic() < end:
            value = check()
            if value:
                return value
            time.sleep(0.01)
        raise AssertionError("timed out")
    return wait
