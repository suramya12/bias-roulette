# Pop & Latin

Artists who sing in English or Spanish, and a few who sing in Portuguese or French. `src/pop-entry.js` holds the settings of this side.

This folder is two things. `data/` and `scripts/` are the Pop & Latin side. **`src/` and `styles.css` are the game for all four sides**: a change there changes K-pop, Anime and Bollywood too. [CONTRIBUTING.md](../CONTRIBUTING.md#where-things-are) says what is where, and how to add a song, an artist or a photo.

| File | What it is |
|---|---|
| `scripts/roster.mjs` | Edit this. The artists (`ROSTER`, `BIAS_EXTRA`), their bands, and corrections of single songs |
| `data/data.json` | What the game loads. Written by `npm run pop:resolve` |
| `data/portraits.json` | Written by `npm run pop:portraits` |

`npm run pop:resolve` reads each artist's Spotify streams and video views from kworb.net, and searches YouTube for big songs without a video there. `npm run pop:audit` then checks the result: no video twice, no picture twice, every rank of the Top 100, a song for everybody. Pages are kept in `pop/.cache/`. `-- --fresh` reads them again.

## Which video, which artist

- **Official videos only.** Lyric videos, visualizers, live and acoustic versions, TV shows and remixes are turned down, unless the song itself is the remix.
- **The lead artist gets the song.** With "Other Artist - Song ft. This Artist" it belongs to the other artist. Of two equal artists, the one who is first in the video's title has it.
- **A member of a band has the band's songs too**, as Gwen Stefani has those of No Doubt. That is `bands` in `scripts/roster.mjs`.
- An artist without a page on kworb.net gets their songs from their official videos alone. Their streams show as "—".

## Correct a song

These are in `scripts/roster.mjs`. Afterwards run `npm run pop:resolve` and `npm run pop:audit`.

| Name | What it does |
|---|---|
| `EXTRA_VIDEOS` | `'Artist\|songtitle': 'id of the video'` gives a song this video. The script prints the big songs it found none for, in this form |
| `EXCLUDE` | `'Artist\|songtitle'` leaves a song out |
| `BAD_VIDEOS` | The id of a video that must never be taken. The next best one is, or none |

An artist whom kworb.net does not list among its first 3,000 needs `spid`, their id on Spotify.

## The Top 100

A song counts the average of its Spotify streams, all versions together, and the views of its official video. The best 100 are the Top 100.
