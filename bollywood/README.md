# Bollywood

Film stars, and the songs that were filmed on them. `entry.js` holds the settings of this side; the game itself is in [`pop/src/`](../pop/src/). How to add a song, a star or a photo is in [CONTRIBUTING.md](../CONTRIBUTING.md#add-a-song).

| File | What it is |
|---|---|
| `data/seeds.csv` | Edit this. A line for each song and star |
| `data/picks.csv` | Edit this. Official videos somebody looked at: song, film, video, views, channel, day it came out, day of the check, title. They are taken without a search |
| `data/credits.csv` | Edit this. Who sings in a video, where the list of the film has another version of the song, with the source |
| `data/aliases.csv` | Edit this. Other spellings of stars, singers and films |
| `data/confirmed.csv` | Edit this. Cards that look wrong to the rules of `npm run bollywood:resolve` and are right, with the source |
| `data/data.json` | What the game loads. Written by `npm run bollywood:resolve` |
| `data/portraits.json` | Written by `npm run bollywood:portraits`, which leaves out photos that no longer answer |
| `new-videos.js` | Written by `npm run bollywood:resolve`: a card of an older video counts for the one that took its place |
| `REVIEW.md` | Written by `npm run bollywood:resolve`: the songs, their videos, and what was not found |

A song belongs to a star who is on screen in it, not to its singers. The singers and the composer stand under it.

A star is on the dial with at least 3 songs. Those with fewer are listed in `REVIEW.md` under "Dropped artists".

`npm run bollywood:resolve` looks only for new lines. `-- --retry-dropped` looks again for the songs without a video, `-- --refresh` for every song. It takes videos from the channels of labels and film companies only.

The Top 100 counts the views of the official video. Nothing here counts streams.
