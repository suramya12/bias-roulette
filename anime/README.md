# Bias Roulette: Anime

The third side: anime openings, endings and insert songs, plus animated music videos (KPop Demon Hunters, K/DA, Linkin Park…) behind an on/off switch. The unit is always the song, never the show. The design is in [`DESIGN.md`](DESIGN.md); build briefs are in [`briefs/`](briefs/).

## The page

Open `/anime/` after `npm start`. Pull a song from the ring; use OP, ED and Insert chips or the small **+ Animated MVs** switch to filter. **Auto** chains songs, and **⇄ Version** switches copies from the start. Failed copies fall through to a backup; after three failed songs in a row, Auto pauses with **Resume**. The browser remembers filters, Auto, sound, preferred copies and local copy strikes.

## Add songs

Append one line per song to a seed list. Nothing else needs editing.

- `data/seeds/themes.txt`: `Artist | Song | Show | OP|ED|IN | year [| aka Other name; Another]`
- `data/seeds/animated-mv.txt`: `Artist | Song | Source | MV | year [| aka …]`

If you already know the official video, put its id at the end of the line and nothing is searched: `… | OP | 2026 | aka 飛ぶ時 | yt ARj1adoUoEU` (up to four ids, separated by `;`). Such a copy must be on a channel listed in `data/channels.json` and must play on other sites; it may be below 720p, because old official videos often are.

`aka` names make search work for what people actually call a song (FLOW's "GO!!!" is "Fighting Dreamers" to most fans). The search in the Collection finds them too: "Zankoku na Tenshi no Thesis" comes up for "Cruel Angel".

A new group of extras (say game music videos) = one line in `data/kinds.json` plus its own seed file. Its on/off switch will appear on the page by itself.

## Find videos

```bash
npm run anime:resolve
```

Only new or changed lines are searched (`-- --refresh` re-searches all, `-- --only "text"` one song). It reads YouTube's own pages, about one request every 2.5 s, and backs off when YouTube pushes back. Pages are cached in `anime/.cache/` (not committed).

Each song keeps up to **4 copies**, best first: official creditless, official TV cut, official MV, then fan uploads. Every copy must:

- pass the junk filter (no AMVs, covers, nightcore, sped-up, lyric, "1 hour" versions…);
- be allowed to play on other sites;
- be **HD** (720p or better, read from the video's own format list).

A fan upload also needs **1M+ views or 3+ years online**. "Official" means the channel is listed in `data/channels.json` → `trusted` (reviewed by hand); `blocked` channels (cover bands, re-uploaders) are never used.

53 songs still play a fan upload, all from version 1.2.0, because no official video of that recording was found that plays on other sites. To replace one, put the official id behind `yt` in its seed line: official copies push the fan uploads out.

Results: `data/catalog.json` (what the page reads) and `REVIEW.md` (problems first). The first copy of a song does not change by itself while it still plays, because saved cards are stored by its video id. When you change it on purpose, see [Cards](#cards). Manual picks go in `data/overrides.json` (`"Artist | Song": "VIDEO_ID"`, or `null` to drop a song); scripts never write it. An official lyric video needs its id in both places, in the seed line after `yt` and in `overrides.json`, because the junk filter refuses the word.

## Cards

A card is saved under the video id of its song. When a song gets another video, `npm run data:anime-engine` compares with the `data/data.json` it replaces, writes the old id into `data/retired.json`, and gives the song a field `was` with all ids it had. The page turns the old card into the new one, so nobody loses a card. If the script says `No song any more for the card …`, that song has left the wheel or got another name. If that was a mistake, fetch the last `data/data.json` and `data/retired.json` back from git before the next run. To do both to one song, rename it and change its video in two runs, first the name, then the video.

`test/cards.test.mjs` checks that every card of version 1.2.0 still has its song.

## Keep it healthy

```bash
npm run anime:health
```

Re-checks every stored copy and logs it in `data/health.json`:

- **Booted at once**: video removed, private, account closed, or embedding switched off.
- **Strikes**: other failures count 1 per check; **3 strikes in total** (not in a row) and the copy is booted.
- Our own network or throttling problems never count, and region blocks never ban a video for everyone.
- Booted videos are never picked again. Songs below 4 copies get refilled; a song with none is set aside in `REVIEW.md` (its seed line stays, so a later run can try again).

## First test (2026-11-17)

40 songs (32 anime themes from 1981 to 2023, 8 animated MVs): **39 playable**, 29 with all 4 HD copies. Set aside: "God knows..." (no HD copy that passes the rules).
