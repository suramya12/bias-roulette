# Bias Roulette companion

Optional. It runs the game on your own computer and adds buttons to it: save the song that plays or your whole Collection as audio or video files, with title, artist, year and cover. The public site has none of this.

**Downloading from YouTube is against YouTube's terms unless the video's licence or its owner allows it. You run this program yourself, and you are responsible for what you save with it.** Most music videos in the game do not allow it. Videos under a Creative Commons licence do.

## Start it

You need:

- Python 3.11 or newer
- [ffmpeg](https://ffmpeg.org/download.html), which also brings ffprobe
- [Deno](https://docs.deno.com/runtime/getting_started/installation/) 2.3 or newer, or [Node.js](https://nodejs.org/) 22 or newer

The companion does not run without the game. Get both in one of these ways:

- **A clone of this repository** has both.
- **From a [release](https://github.com/suramya12/bias-roulette/releases):** download the zip that ends in `-site.zip` and the one that ends in `-companion.zip`, and unpack both into the same folder. You then have one folder, `bias-roulette-` and the version, with `index.html` and `companion` in it. If your computer made two folders, move `companion` and `site-files.json` from the one into the other, beside `index.html`.

In that folder, on Windows:

```bat
cd companion
python -m venv .venv
.venv\Scripts\python -m pip install -e .
.venv\Scripts\bias-companion doctor
.venv\Scripts\bias-companion serve
```

On macOS and Linux:

```bash
cd companion
python3 -m venv .venv
.venv/bin/python -m pip install -e .
.venv/bin/bias-companion doctor
.venv/bin/bias-companion serve
```

`doctor` says what is missing. `serve` opens the game at `http://localhost:5190`. The link it prints is new at every start, and only a browser that opened it can use the companion.

All commands on this page start in the folder `companion`. Where the program or the game says only `bias-companion`, write `.venv\Scripts\bias-companion` on Windows and `.venv/bin/bias-companion` on macOS and Linux.

## In the game

- **Save song** is under the player, with the format beside it.
- **Saved songs** is in the header of every page. While songs are being saved it says how far they are, for example "Saving 2 of 12". It opens the queue and the history over the page: put a song first, pause, cancel or retry, search what you saved, and open a file's folder.
- **Collection** offers to save the songs you collected.
- Your cards here are separate from those on the public site. To bring those here, open **Settings** there and choose **Save to a file**, then open the queue here and choose **Add a progress file**.

Songs go to `Music/Bias Roulette`, one folder for each side of the game. `--library DIR` picks another place. Close the companion whenever you like: the queue goes on at the next start.

## Command line

On Windows:

```bat
.venv\Scripts\bias-companion get https://youtu.be/SkVqJ1SGeL0
.venv\Scripts\bias-companion get SkVqJ1SGeL0 --audio mp3
.venv\Scripts\bias-companion get SkVqJ1SGeL0 --video 1080
.venv\Scripts\bias-companion list llamigos
.venv\Scripts\bias-companion list --unsaved
.venv\Scripts\bias-companion doctor --online
```

On macOS and Linux:

```bash
.venv/bin/bias-companion get https://youtu.be/SkVqJ1SGeL0
.venv/bin/bias-companion get SkVqJ1SGeL0 --audio mp3
.venv/bin/bias-companion get SkVqJ1SGeL0 --video 1080
.venv/bin/bias-companion list llamigos
.venv/bin/bias-companion list --unsaved
.venv/bin/bias-companion doctor --online
```

- `get` saves a video as audio in M4A. `--audio` takes `mp3` or `opus` instead, and `--video` a height: 480, 720, 1080, 1440 or 2160. The example is an open film of the Blender Foundation (CC BY).
- `list` searches what you saved. `list --unsaved` shows what failed, and why.
- `doctor --online` also asks whether YouTube answers today.

`--help` after `get`, `list`, `serve` or `doctor` shows every option.

## When YouTube refuses

YouTube changes often, and [yt-dlp](https://github.com/yt-dlp/yt-dlp), which does the downloading, follows with a new version. If songs that used to work fail, update it and try again. On Windows:

```bat
.venv\Scripts\python -m pip install --upgrade "yt-dlp[default]"
```

On macOS and Linux:

```bash
.venv/bin/python -m pip install --upgrade "yt-dlp[default]"
```

The companion never updates anything by itself. `doctor` prints this command for your computer.

| Message | What to do |
|---|---|
| YouTube is limiting this connection | It asked for too many videos. The queue is on hold and keeps its songs. Press **Continue** in about an hour. The companion asks for at most about 260 videos an hour to avoid this. |
| YouTube wants proof that a person is asking | Wait some hours, or use another network. The companion does not answer such checks. |
| YouTube refused the download | Update yt-dlp. |
| Only for signed-in adults, only for paying members, copy-protected, blocked in your country | These cannot be saved. The companion does not work around them. |
| The drive is full | Free some space, then press **Continue**. |
| ... is not there. Connect that drive | The folder given with `--library` is on a drive that is not connected. Nothing was changed. |
| Another program holds the companion's list of songs | A backup or sync program may be reading your library folder. Close it, or wait until it is done, then press **Continue**. Finished songs are not lost. |

When three songs that follow each other fail because of the connection, the queue stops and waits for you. The two YouTube messages also hold the queue when you close the companion and open it again: for one hour, or three hours when YouTube wants proof of a person. **Continue** ends the wait at once.

## What it does not do

It never reads browser cookies, never signs in, and never gets around copy protection or age checks. It listens on this computer only, and other web pages cannot use it: [`bias_companion/guard.py`](bias_companion/guard.py) says how that is enforced.

## Take it to a computer without this repository

On Windows:

```bat
.venv\Scripts\python scripts/bundle.py
```

On macOS and Linux:

```bash
.venv/bin/python scripts/bundle.py
```

This writes a package with the game inside, a `.whl` file, to `companion/dist`. On the other computer, make a folder `companion` with an environment as under [Start it](#start-it), but install that file: write its name in place of `-e .`. The other commands stay the same. It is for your own computers: the game's artwork, photos and song data are not covered by the code's licence.

## Remove it

Close the companion, then delete these:

- the folder `companion/.venv`, or the whole game folder
- `.bias-companion` in your library folder, usually `Music/Bias Roulette`: the list of saved songs and the parts of unfinished downloads. The songs themselves are yours to keep.
- in the browser, the site data of `localhost`: the cards you won there

yt-dlp may also leave a small cache, the folder `.cache/yt-dlp` in your home folder. Nothing else on your computer is changed.

## Tests

They need a clone. On Windows:

```bat
.venv\Scripts\python -m pip install -e ".[test]"
.venv\Scripts\python -m pytest
.venv\Scripts\python -m pytest -m real
node tests/browser.mjs
```

On macOS and Linux:

```bash
.venv/bin/python -m pip install -e ".[test]"
.venv/bin/python -m pytest
.venv/bin/python -m pytest -m real
node tests/browser.mjs
```

- `pytest` takes 3 minutes and needs no network: a stand-in does the download.
- `pytest -m real` downloads the open film from YouTube, about 30 MB.
- `tests/browser.mjs` tries the buttons in Chrome. It takes the `python` of your computer. `PYTHON` names another one, for example the one in `.venv`.
