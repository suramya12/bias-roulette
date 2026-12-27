# Anime

Openings, endings and insert songs, songs of animated films, and animated music videos. A name on the dial is a show or a film, not a singer. `entry.js` holds the settings of this side; the game itself is in [`pop/src/`](../pop/src/). The steps to add a song are in [CONTRIBUTING.md](../CONTRIBUTING.md#anime).

| File | What it is |
|---|---|
| `data/seeds/*.txt` | Edit these. One line for each song |
| `data/overrides.json` | Edit this. Videos chosen by hand: an id for a song, `null` to leave it out. No script writes it |
| `data/channels.json` | Edit this. Channels that count as official (`trusted`), and channels that are never used (`blocked`) |
| `data/kinds.json` | Edit this. The groups of songs, and the seed file of each |
| `data/catalog.json`, `data/runtime.json`, `REVIEW.md` | Written by `npm run anime:resolve`: every song with its videos. The report has the problems first |
| `data/data.json` | What the game loads. Written by `npm run data:anime-engine` |
| `data/health.json` | Written by `npm run anime:health` |

## A line for a song

```text
Artist | Song | Show | OP, ED or IN | year | aka Other name; Another | yt ARj1adoUoEU
```

The last two parts are optional. `yt` names up to four official videos you have looked at yourself, separated by `;`, and nothing is searched. Their channel has to be in `data/channels.json`. `aka` holds the names people really use: FLOW's "GO!!!" is "Fighting Dreamers" to most.

## Finding videos

`npm run anime:resolve -- --trust-catalog` looks for new and changed lines and leaves the rest as it is. `--only "text"` takes only songs with this text, `--refresh` looks for all of them again. YouTube is asked once every 2.5 seconds.

A song keeps up to four videos, so that another one can step in. The first does not change by itself while it plays, because saved cards are stored under it. The order is: official without credits, official as on television, official music video, upload by a fan. Each has to

- be the song itself: no covers, no fan edits, no other speed, no loops;
- be allowed to play on other sites;
- be at least 720 lines high.

An upload by a fan also needs a million views or three years online.

53 songs still play an upload by a fan, all from version 1.2.0, because no official video of that recording was found that plays on other sites. An official id behind `yt` takes the place of the fan uploads.

When a song gets another video, `npm run data:anime-engine` notes the old id in `data/retired.json` and in `new-videos.js`, and a saved card of the old video becomes the card of the new one.

## Videos that disappear

`npm run anime:health` looks at every video again. One that is gone, private or closed to other sites is taken out at once. Any other failure counts, and after the third one the video is taken out. Trouble with our own connection does not count, and neither does a video that is closed in some countries. What was taken out is not chosen again. A song without any video left waits in `REVIEW.md`.

The Top 100 counts the views of the video. Nothing here counts streams.
