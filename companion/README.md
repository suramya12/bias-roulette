# Bias Roulette companion

Optional. It runs the game on your own computer and adds buttons to it: save the song that plays or your whole Collection as audio or video files, with title, artist, year and cover. The public site has none of this.

**Downloading from YouTube is against YouTube's terms unless the video's licence or its owner allows it. You run this program yourself, and you are responsible for what you save with it.** Most music videos in the game do not allow it. Videos under a Creative Commons licence do.

## Start it

You need:

- Python 3.11 or newer
- [ffmpeg](https://ffmpeg.org/download.html), which also brings ffprobe
- [Deno](https://docs.deno.com/runtime/getting_started/installation/) 2.3 or newer, or [Node.js](https://nodejs.org/) 22 or newer

In a clone of this repository, on Windows:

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

## In the game

- **Save song** is under the player, with the format beside it.
- **Saved songs** is in the header of every page. While songs are being saved it says how far they are, for example "Saving 2 of 12". It opens the queue and the history over the page: put a song first, pause, cancel or retry, search what you saved, and open a file's folder.
- **Collection** offers to save the songs you collected.
- Your cards here are separate from those on the public site. To bring those here, open **Settings** there and choose **Save to a file**, then open the queue here and choose **Add a progress file**.

Songs go to `Music/Bias Roulette`, one folder for each side of the game. `--library DIR` picks another place. Close the companion whenever you like: the queue goes on at the next start.

## Command line

```bash
bias-companion get https://youtu.be/SkVqJ1SGeL0                # audio, M4A
bias-companion get SkVqJ1SGeL0 --audio mp3                     # or opus
bias-companion get SkVqJ1SGeL0 --video 1080                    # 480, 720, 1080, 1440 or 2160
bias-companion list llamigos                                   # search what you saved
bias-companion list --unsaved                                  # what failed, and why
bias-companion doctor --online                                 # does YouTube answer today?
```

The example is an open film of the Blender Foundation (CC BY). `bias-companion COMMAND --help` shows every option.

## When YouTube refuses

YouTube changes often, and [yt-dlp](https://github.com/yt-dlp/yt-dlp), which does the downloading, follows with a new version. If songs that used to work fail, update it and try again:

```bash
.venv/bin/python -m pip install --upgrade "yt-dlp[default]"      # Windows: .venv\Scripts\python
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

```bash
python companion/scripts/bundle.py
```

This writes a package with the game inside to `companion/dist`. Install it there with `python -m pip install FILE`, then run `bias-companion serve`. It is for your own computers: the game's artwork, photos and song data are not covered by the code's licence.

## Tests

In the folder `companion`, with the environment from above (on Windows `.venv\Scripts\python`):

```bash
.venv/bin/python -m pip install -e ".[test]"
.venv/bin/python -m pytest                        # 3 minutes, no network: a stand-in does the download
.venv/bin/python -m pytest -m real                # downloads the open film from YouTube, about 30 MB
node tests/browser.mjs                            # the buttons in Chrome
```

The last one takes the `python` of your computer. `PYTHON` names another one, for example the one in `.venv`.
