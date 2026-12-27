# Bias Roulette: Pop & Latin

The English-language and Latin pop side of Bias Roulette. It lives in `pop/`; the K-pop side is the site root. The genre menu at the top left of either page switches between them and keeps you in the same mode (Roulette or Top 100). No build step, no dependencies.

- **Roulette**: the same rules as the K-pop side. Every artist in the deck is on the wheel: spin to draw 5 finalists, then the wheel holds only those 5 and the first to 3 hits wins. That artist's songs go on the wheel for another draw and showdown, and the winning song's official MV plays in the page. **Choose for me** plays the remaining spins quickly. Two decks, picked with the chip under the header:
  - **All**: every English and Latin act of `scripts/roster.mjs` (`ROSTER` and `BIAS_EXTRA`).
  - **Favourites**: a curated 100 on a gold wheel (the `BIAS` list, in its own order). Fifth Harmony counts as a group; members who also had a band (Gwen Stefani, Nicole Scherzinger, Cheryl, Andrea Corr, Anahí, Mette Lindberg, Gloria Estefan) get their band's songs on their wheel too.
  - **Auto** (next to Start over): with **Autoplay** on, a new round plays by itself when the MV ends (or a few seconds after a video that can't play here). Add **Same artist** to keep the artist and draw another of their songs, never the one that just played. Shared by both decks and remembered in the browser.
- **Top 100**: a ring of face-down photocards on a concert stage. Pull a card (button, tap the ring, or Enter/Space): the ring spins round to it, tap again to stop early, and its MV plays. Same pull machine as the K-pop side (`../src/pull-machine.js`); **Sound on/off** sits next to Pull. **Auto** next to Pull keeps songs coming: a quick spin and the next card plays when an MV ends. After 3 videos in a row that can't play here, Auto pauses with a Resume button; if the browser blocks autoplay, a Tap to play button appears. The full ranked chart sits below the stage; tap a row to play it.

Every artist and song you win is saved in your browser (localStorage) and shown in the **Binder**.

Links: `pop/#roulette`, `pop/#roulette/favs`, `pop/#top100`. With no hash the page opens the deck you used last.

## Run it

Needs Node 18 or newer.

From the repository root (it serves both sides):

```bash
npm start
```

Open http://localhost:5173/pop/. For a phone on the same Wi-Fi, run `npm run lan` and open the phone address it prints.

Run the tests and data scripts from inside `pop/`:

```bash
node --test
```

## Rebuild the data

```bash
node scripts/chart.mjs
node scripts/portraits.mjs
```

Then check the result:

```bash
node scripts/audit.mjs
```

It fails if a video is used for two songs, two cards share art, a soloist has band songs, a wheel repeats a song, a Top 100 rank is missing, or a bias artist has no songs.

Downloaded pages are cached in `.cache/` (gitignored). Add `--fresh` to either script to download everything again.

- `scripts/roster.mjs`: the artists, their bands and the lists that steer the scripts. An act outside kworb's top-3000 list needs its Spotify artist id pinned with `spid`.
  - `ROSTER` and `BIAS_EXTRA` are one list in two parts: the scripts only read `ALL`, which is both. Every artist in it is on the wheel and gets songs, a rank and a photo in the same way. A new artist goes at the end of `ROSTER`.
  - `BIAS` is the curated 100, in its own order. It decides who gets a `bias` position in `data.json`, nothing else. `BIAS_EXTRA` holds the names of it that `ROSTER` does not have.
  - `BANDS`: their songs are also on the wheels of the members who have a card.
- Acts with no kworb Spotify page at all (Esmée Denters, Diana Vickers, The Asteroids Galaxy Tour) show `—` for streams and their score is views / 2.
- `data/catalog.json`: the song list, one line per song. This is the file to edit. Visitors' saved cards are stored by video id, so **a line leaves this list, or gets another video, only together with a line in `data/retired.json`**.
- `data/retired.json`: videos that left the list, `{"id","t","by","now","why"}`. `now` is the video that took its place: who owns the old card then has the new one, and the old id stays saved. Without `now` the card stays saved and is not shown. `scripts/chart.mjs` writes `src/new-videos.js` from it for the page, and keeps these videos from coming back.
- `data/channels.json`: the channels a video may come from, each with its address (`at`), who it belongs to (`is`) and what says so (`from`): a link from MusicBrainz or Wikidata, YouTube's check mark, or "by hand" and what was read. "No source links it" marks the weakest ones, where only the page of a video speaks for the channel. `scripts/chart.mjs` refuses a song whose channel has another address: two channels can have the same name, and one of them is a fan's.
- `scripts/chart.mjs`: reads the song list, takes Spotify totals per artist (`/spotify/artist/<id>_songs.html`) and YouTube views (`/youtube/artist/<slug>.html` and the all-time top videos list) from kworb.net, and writes `data/data.json`. Every song of the list is in the result and on its artist's wheel; there is no limit per artist.
- `scripts/portraits.mjs`: picks a Wikimedia Commons photo for each artist. Writes `data/portraits.json`.

### Add a song

Add one line to `data/catalog.json`:

```json
{"id":"YouTubeId11","t":"Song title","by":"Artist","with":["Second lead artist"],"y":2026,"up":"2026-01-31","kind":"mv","ch":"Channel name","v":123456}
```

`id`, `t`, `by` and `ch` are required. `ch` is the channel's name as `https://www.youtube.com/oembed?url=…` gives it (`author_name`, its address is in `author_url`); a new one needs a line in `data/channels.json` first. `by` is the artist or band named first; `with` lists the other lead artists of the roster, so the song is on their wheels too. When the title on YouTube names one that the line does not, `scripts/chart.mjs` refuses it, unless the wheel of that artist has the song already. `kind` is `mv`, `performance`, `special`, `lyric` or `visualizer`. Then add what YouTube says of the video to `data/videos.json`: its title, its length in seconds (`null` when you do not know it) and the address of the channel (the end of `author_url`):

```json
"YouTubeId11":["Artist - Song title (Official Video)",215,"@ArtistVEVO"]
```

Then run `node scripts/chart.mjs` and `node scripts/audit.mjs`. `chart.mjs` stops when YouTube's title speaks of an invitation, an interview, a teaser, a whole album or pictures from the set, when a stage performance is listed as `mv`, and when the video is shorter than 95 seconds or longer than 720. Some of these are songs all the same: say what it is in a fourth field (`"an interlude"`).

### What belongs in the list

- **Official videos only**, from the channel of the artist, the label, the film or the distributor. A check mark or "Official" in a channel's name proves nothing: read what the channel says about itself. The music video comes first, then an official performance video, then an official lyric video or visualizer. Audio uploads, teasers, dance practices, fan videos and reactions do not count. An official concert or television video counts only when the song has no other official video, as `performance`.
- **One line per song.** The same song by a person and by their band would stand twice on one wheel, so it is listed once. Remixes, acoustic versions and other languages of the same recording are not separate songs. The data step refuses a remix or an acoustic take next to the song itself. A numbered sequel ("Alone, Pt. II", "Go Hard 2.0") is a song of its own.
- **Lead credit only.** A song with this artist as a guest (`Other Artist - Song ft. This Artist`) belongs to the other artist.
- Titles are written as the artist writes them, without "(Official Video)" and the like.

`scripts/chart.mjs` prints the songs kworb knows a video for that the list lacks (all of them in `.cache/lacking.json`). It is a hint, not a list to copy: look at each video first. `EXCLUDE`, `EXTRA_VIDEOS` and `BAD_VIDEOS` in `scripts/roster.mjs` steer that hint. The newest videos found by `scripts/latest.mjs` are added to the list by themselves.

### Fix a wrong photo

Add the exact Commons file name to `FILE` at the top of `scripts/portraits.mjs`, or change the pinned Wikipedia article in `roster.mjs`. Artists with no usable Commons photo get a frame from an MV they lead, and no two artists share a picture.

## Scores and rarity

- **Score** = (Spotify streams across all versions + official MV views) / 2.
- **Overall rank** is a song's position among every scored song. It is the card's rank everywhere: chart, ring, wheel and binder.
- **Song rarity**: Legendary #1–10, Epic #11–30, Rare #31–100, Common outside the Top 100.
- **Artist Power** (1–10) ranks artists by solo-song score plus a third of band-song score (groups count their own songs fully). Each step is a tenth of all artists, so Power 10 is the top 10%. Power 9–10 is Legendary, 7–8 Epic, 5–6 Rare, the rest Common.
- Artist stat stones show band songs and solo songs. A soloist shows 0 / N.

## Pictures

No AI-generated likenesses. Artist cards use freely licensed photos from Wikimedia Commons, credited under the big card with photographer and licence. Song cards use the song's own YouTube MV thumbnail.

## Deploy

All paths are relative, so the site works under a sub-path. It is published with the rest of the repository (see the root README).

## Credits

Fan project, not affiliated with any artist or label. Stream and view counts come from kworb.net. Videos are YouTube embeds. Artist photos are from Wikimedia Commons under their own licences (mostly CC BY / CC BY-SA). Every photo is credited on the page: under the big card, and in the **Photo credits** list in the footer.
