# Pop & Latin

Artists who sing in English or Spanish, and a few who sing in Portuguese or French. `src/pop-entry.js` holds the settings of this side.

This folder is two things. `data/` and `scripts/` are the Pop & Latin side. **`src/` and `styles.css` are the game for all four sides**: a change there changes K-pop, Anime and Bollywood too. [CONTRIBUTING.md](../CONTRIBUTING.md#where-things-are) says what is where, and how to add a song, an artist or a photo.

| File | What it is |
|---|---|
| `data/catalog.json` | Edit this. The songs, a line for each. Saved cards are stored under the `id`, so a line leaves, or gets another video, only together with a line in `data/retired.json` |
| `data/retired.json` | Edit this. Videos that left the list, and why. `now` names the video that took the place: whoever has the old card then has the new one |
| `data/channels.json` | Edit this. The channels a video may come from, whose they are, and what says so. `npm run pop:resolve` refuses a song from any other channel |
| `data/videos.json` | Edit this. What YouTube says of each video: title, length in seconds, address of the channel. A fourth field says why a video stays that looks wrong |
| `scripts/roster.mjs` | Edit this. The artists (`ROSTER`, `BIAS_EXTRA`) and their bands |
| `data/data.json` | What the game loads. Written by `npm run pop:resolve` |
| `data/portraits.json` | Written by `npm run pop:portraits` |

`npm run pop:resolve` takes the songs from `data/catalog.json`, adds each one's Spotify streams and video views from kworb.net, and prints the songs kworb.net knows a video for that the list lacks. That is a hint and not a list to copy: look at each video first. `npm run pop:audit` then checks the result: no video twice, no picture twice, every rank of the Top 100, a song for everybody. Pages are kept in `pop/.cache/`. `-- --fresh` reads them again.

## Which video, which artist

- **Official videos only.** The music video comes first, then an official performance video, then an official lyric video or visualizer. Audio, teasers, live and acoustic versions, dance practices and TV shows do not count. Neither do remixes, unless the song itself is the remix.
- **The lead artist gets the song.** With "Other Artist - Song ft. This Artist" it belongs to the other artist. Of two equal artists, the one who is named first is `by`, the other is in `with`. Both have it on the dial.
- **A member of a band has the band's songs too**, as Gwen Stefani has those of No Doubt. That is `bands` in `scripts/roster.mjs`.
- An artist without a page on kworb.net gets their songs from their official videos alone. Their streams show as "—".
- **Three songs play a fan's upload**, because they were in the game before and have no official video: "I Wanna Be Yours" and "Mardy Bum" by Arctic Monkeys, "Blackbird" by The Beatles. Nobody should lose a card.
- `npm run pop:resolve` stops when a title speaks of a teaser, an interview, a whole album or the making of a video, when a video is shorter than 95 or longer than 720 seconds, when YouTube names a second lead artist who is not in `with`, and when a remix stands next to its song. The line in `data/videos.json` can say why it is right all the same.

## Correct a song

A title, an artist or a year is corrected in the song's line in `data/catalog.json`. Then run `npm run pop:resolve` and `npm run pop:audit`. `EXCLUDE`, `EXTRA_VIDEOS` and `BAD_VIDEOS` in `scripts/roster.mjs` change only the hint about songs that are missing.

An artist whom kworb.net does not list among its first 3,000 needs `spid` in the roster, their id on Spotify.

## The Top 100

A song counts the average of its Spotify streams, all versions together, and the views of its official video. The best 100 are the Top 100.
