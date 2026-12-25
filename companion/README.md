# Bias Roulette companion

Optional. It runs the game on your own computer and adds a **Save song** button under the player. The public site has no such button.

Save only what you have the right to keep. YouTube's terms do not allow downloads without permission from YouTube or the owner.

## Start it

You need Python 3.11 or newer, [ffmpeg](https://ffmpeg.org/download.html), and Deno 2.3+ or Node.js 22+. In a clone of this repository:

```bash
cd companion
python -m venv .venv
.venv/bin/python -m pip install -e .        # Windows: .venv\Scripts\python -m pip install -e .
.venv/bin/bias-companion doctor             # says what is missing
.venv/bin/bias-companion serve              # opens the game at http://localhost:5190
```

Songs go to `Music/Bias Roulette`, one folder per genre, with title, artist, year and cover. Another folder: `--library DIR`.

## Command line

```bash
bias-companion get https://youtu.be/VIDEO_ID --audio mp3     # or m4a, opus
bias-companion get https://youtu.be/VIDEO_ID --video 1080
bias-companion list
```

## What it does not do

It never reads browser cookies, never signs in, never updates itself, and only listens on this computer. Other web pages cannot use it: see `bias_companion/guard.py`.

## Tests

```bash
python -m pip install -e ".[test]"
python -m pytest
```

They use a stand-in for the download, so no network is needed.
