# K-pop

Idols of the big and the not so big groups, soloists, and their songs. `entry.js` holds the settings of this side; the game itself is in [`pop/src/`](../pop/src/). How to add a song, an idol or a photo is in [CONTRIBUTING.md](../CONTRIBUTING.md#add-a-song).

The sources are not in this folder but in `data/`, because this was the first side:

| File | What it is |
|---|---|
| `data/roster.json` | Edit this. `groups` with their songs, `sets` for sub-units and project groups, `idols` with their group, their `sets` (`also`) and their solo songs (`solo`) |
| `data/overrides.json` | Edit this. Videos chosen by hand: a link or an id for a song, `null` to leave the song out. No script writes it |
| `data/videos.json`, `data/dropped.json` | Written by `npm run resolve`. `REVIEW.md` and `DROPPED.md` show the same for reading |
| `data/charts.json` | Written by `npm run charts`: Spotify streams and video views from kworb.net |
| `data/kpop-views.json` | Written by `npm run kpop:views`: views of the songs that are not in that chart |
| `data/portraits.json` | Written by `npm run portraits` |
| `kpop/data/data.json`, `kpop/data/portraits.json` | What the game loads. Written by `npm run data:kpop` from all of the above |

## The dial

An idol has the songs of their group, of the sets they were in, and their own. An idol without any song that has a video is not on the dial. The 100 songs with the highest average of streams (all versions on Spotify) and views (official video) are the Top 100.

## Finding videos

`npm run resolve` looks only for songs that are new. It wants the channel of the artist or the label and a video that may play on other sites, and it turns down audio, lyric, teaser, practice and concert uploads. `REVIEW.md` lists the doubtful ones first.

| Option | What it does |
|---|---|
| `-- --only "text"` | Only songs with this text in the artist or the title |
| `-- --checked facts.json` | Does not ask YouTube about videos that are in this file. `scripts/checked.mjs` says what it holds. `npm run kpop:views` takes it too |
| `-- --recheck-flagged` | Looks again for the doubtful ones |
| `-- --retry-dropped` | Looks again for the songs without a video |
| `-- --refresh` | Looks for every song again, for hours |

A country in which a video is closed cannot be seen from here. The player shows a link to YouTube then.

`npm run charts` prints the songs of the chart for which it found no video. `EXTRA_VIDEOS` in `scripts/charts.mjs` takes their ids.
