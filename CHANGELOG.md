# Changelog

## 2.0.0 (2026-12-27)

A new game on the old collection: one dial, a Cup to play and to send, your own wheel, and it works without a connection. Every card you have won is still there.

### Play
- **One dial for everything.** It carries every artist of a side and stands at the edge of the window, with one round button that does what comes next. One press picks an artist, then one of their songs, and the video plays. Press again and the dial stops within a second. Throw it by hand, or turn it to a name and choose that one.
- **Cup.** 8, 16 or 32 songs or artists, two at a time, and you choose the one that stays. A finished cup has a link: a friend plays the same one and sees where you agree. A cup you leave waits for you.
- **Today's cup.** Eight songs, the same for everybody, from another side each day. The home page names your champion and counts the days in a row. The text to send gives nothing away.
- **My wheel.** Put the artists you like on a wheel of your own, or leave out those of whom you have every song. A cup can be drawn from it too. After your first spin, the button under the video leads to it: *All idols*, *All artists*, *All titles* or *All stars*.
- **Decide together.** Behind the same button: 2 to 12 people around one phone name a song or an artist each, and the dial decides. What several people name has the larger share.
- **Ranking.** The songs you chose in cups, in your order. It appears in the Collection after 20 choices in two cups.
- **Showdowns are an option now.** A spin goes straight to one artist and one song. In Settings you can have the finalists back: up to three and the first to two hits, or up to five and the first to three.
- **Pictures to send** of a spin, a cup and your collection, all in one style.

### Music
- **Many more songs, on every side.** Each artist was looked through from the first release to 26 December 2026, and new artists, shows and stars came with it. The home page has the numbers. [Songs left out](https://github.com/suramya12/bias-roulette/blob/main/docs/songs-left-out.md) names the songs that were looked for and are not here, and why.
- **Cards play the song they name.** Where 1.2.0 had a cover, a dance video or another song of the film, the card plays the official video now. The card you have counts for it.

### Look
- New on every page, light and dark as your device has it. There are four places, always in the same order: Spin, Cup, Top 100, Collection.
- Top 100: large ranks, with the video views behind each, and the Spotify streams on K-pop and Pop. The list and the dial move together.
- Collection: what you won as pictures, what is missing as names. One search finds artists and songs, and every artist, song and set has a page of its own. The Passport is part of it now.
- An artist without a photo is shown by their song titles.
- Everything works with the keyboard, at a width of 320 pixels and with reduced motion, and axe, a checker for accessibility, finds no serious fault.
- Gone: the pull machine, stage pictures, particles, confetti and foil cards.

### On your device
- The site can be installed as an app. A side where a video has played once starts, spins and shows your collection without a connection. Videos and photos need one, and a line at the top says when there is none.
- A first visit loads at most 260 KB up to the video of a spin, the photo of the artist included and YouTube's own files not. That holds with 10,000 songs on a side too. Until the first video plays, an artist whose photo has no light size is shown by their song titles.
- When songs do not come, Spin, the Cup and the Collection say so in one line, with one way to try again.
- *Save to a file* in Settings holds your cards, cups, ranking, wheel and days in a row, and brings them to another browser. Of more than 40 cups of a side the newest are kept.
- The video player keeps to YouTube's rules: nothing lies over it, and a video starts by itself only while you can see it.

### The companion
- New and optional: a program for your own computer that runs the game there and can save songs as files. It is not part of the site. Downloading from YouTube is against YouTube's terms unless the video's licence or its owner allows it, and most music videos do not. Read `companion/README.md` before you use it.

### For developers
- `CONTRIBUTING.md` is new: set-up, checks, how to add a song, an artist, a photo or a set, how to write a mode, and how a release is made.
- Node.js 22 or newer. `npm test` runs every test; `test:browser`, `test:cup` and `test:offline` run the game in Chrome.
- `npm run check:data` says whether the songs can be published. `npm run landing` also writes the numbers in `README.md`. `npm run photos` asks Wikimedia how much new photos weigh; run it after each change to a `portraits.json`.
- The build cuts each side's data into parts that load when they are needed. A mode asks for songs with `songsOf` and `allSongs`, which are promises. `pop/src/modes.js` describes all a mode gets.
- Every pull request is checked by GitHub Actions. The site is published from there as well, so Settings, Pages, Source has to be "GitHub Actions". A tag makes a draft release.
- The code is under the MIT licence. Artwork, photos and song data are not covered by it.
- `npm run anime:resolve -- --trust-catalog` works: npm gave the option to another program before, and every song was searched again. For the same reason `npm run pop:resolve` no longer fetches photos; that is `npm run pop:portraits`.

### Removed
- `pop/package.json` and `pop/scripts/serve.mjs`: `npm start` in the main folder serves all sides.
- `src/identity.css`, `src/outfit.woff2`, `src/art.js`, `src/pull-machine.js`, `src/wheel.js`, `src/fx.js`, `landing-art/` and other files of the old look.
- `anime/src/`, the old Anime page, and `anime/DESIGN.md` and `anime/briefs/`, which described it.
- `npm run video-ids` and `npm run anime:runtime`, with the files they wrote. Nothing read them.

## 1.2.0 (2026-12-13)

### Design
- New look from the `ChatGPT` branch, now on main: a record-sleeve landing page with Play roulette and Top 100 buttons, a genre deck, Surprise me, How to play and a Passport button.
- The wheel is tonal with a lime pointer and pegs, shows the name under the pointer while it spins, and stops early when you tap it again. Finalists land in a five-slot "Draw your finalists" panel.
- Each side keeps its own colour through one shared stylesheet (`src/identity.css`). The Outfit typeface is served from the site (`src/outfit.woff2`), so no font request leaves it.

### Fixed on top of that branch
- A double click on Spin no longer counts as "stop": the second tap only brakes the wheel after 450 ms.
- Link previews work again (`og:image`, `og:url` and the large Twitter card had been dropped). `og.png` is redrawn from the new landing page.
- TVs and 4K screens get their zoom back on all four sides, and the wheel is sized so it still fits a 1080p screen when zoomed.
- Neighbouring wheel slices never share a shade, the name readout keeps up in a background tab, and the landing glow resets when the pointer leaves the window.
- Screen readers hear "Sound" with its on/off state, and the Passport button says how many cards are collected.
- The landing page's background scene loads on GitHub Pages too (it was requested from the domain root and only worked locally).
- Removed files nothing loaded any more (three per-side stylesheets, the old stage script and its crowd colours).

### Songs
- K-pop: 1,234 songs (was 1,218). 15 official MVs from the last month added (NAYEON, CL, TXT, TAEYEON, WENDY, D.O., JISOO, LISA, KISS OF LIFE, LUCY, tripleS, IVE, EXO-KASE). TXT "Angel Bite" and ENHYPEN "I Want You" now play the main MV instead of a second upload. The Top 100 is rebuilt from fresh chart data and gains KATSEYE "Gabriela", which was missing.
- Pop & Latin: 3,137 songs (was 3,125), rebuilt from fresh streams and views. 13 official MVs from the last month are now the newest-MV pick on their artist's wheel: The Weeknd "Hong Kong", Ozuna, Anuel AA, Myke Towers, Feid, Yandel, Alan Walker, Sean Paul, Imagine Dragons, Paul McCartney, Pabllo Vittar, Manuel Turizo and Hilary Duff. The Top 100 changes by one song (Coldplay "The Scientist" in, Don Omar "Danza Kuduro" out).
- Anime: 434 songs across 285 titles (was 355 across 250). 79 themes and film songs from 2025 and 2026 added, from Gachiakuta and Frieren season 2 to Zootopia 2. 47 more are listed in `anime/REVIEW.md` with no official or old-enough copy yet.
- Bollywood: 918 songs (was 825). 34 songs from 2025 and 2026 added (there were four), and 59 older songs recovered now that Sony Music India VEVO, Sony Music South VEVO, Universal Music India VEVO and T-Series Bollywood Classics count as official channels.

### Tools
- `npm run bollywood:resolve` only searches songs it has not seen. `-- --retry-dropped` tries dropped songs again and `-- --refresh` starts over. A song removed from `data.json` by hand stays removed.
- `npm run anime:resolve -- --trust-catalog` keeps the committed catalogue on a fresh clone and searches only new seed lines.
- `npm run build` writes the deployable site to `.cache/site`.
- YouTube now serves some search pages in a newer layout. The Pop chart and the anime resolver ask again when they get one, instead of treating the song as having no video (this had dropped songs such as RAYE "Escapism.").
- Pop: `pop/data/latest.json` entries may carry a `views` number, used when YouTube refuses the watch page. An `EXTRA_VIDEOS` id that kworb does not list gets its view count from YouTube.

## 1.1.1 (2026-11-21)

### Data
- K-pop: songs outside the streaming chart now show their real MV view count instead of "—" (about 1,100 songs, from kworb.net with YouTube as a fallback). Refresh with `npm run kpop:views`, then `npm run data:kpop`.
- K-pop: songs outside the chart are ranked by MV views, so rarer cards are the less-watched songs.
- K-pop: seven songs played the wrong video and now play the official one: g.o.d "Road" (was Lil Nas X), D.O. "Sing Along!" and "Popcorn" (were other artists' songs), KARA "Mister" (was another group's song), JOY "Je T'aime" (was the original singer's version), Whee In "In The Mood" (was a reaction video) and LISA "MONEY" (was a fan upload).

## 1.1.0 (2026-11-21)

Polish release from the cross-edition UI/UX audit.

### Consistency
- One set of deck rules (`pop/src/deck.js`) now feeds the hub, the wheel, the Collection and the Passport, so their counts agree (K-pop: 170 idols, Pop & Latin: 164 artists, Anime: 250 titles, Bollywood: 100 stars).
- The Collection lists only cards you can actually win. Songs that Roulette can award are no longer missing from it.
- Menus and the Collection use each edition's own colours (no K-pop purple in Bollywood or Anime).
- Anime calls its wheel entries "titles" and labels animated MVs as such. Bollywood copy uses "their songs".
- Anime gets the crowd particles the other editions have.

### Roulette
- The wheel shows 24 readable slices at a time while still drawing from the whole deck.
- Wheel ticks, a chime for the round-one winner and a fanfare for the song, controlled by the header Sound button (now shared by both modes).
- The song reveal keeps "Drawn for …" so the round-one winner stays visible.
- Song cards with no stream or view data show "—" instead of an empty block.
- Stat labels wrap instead of truncating ("SOLO SON…").
- The Auto menu opens below its button and no longer covers the finalists.
- The result scrolls in under the header instead of behind it.

### Collection
- Search, a "Collected only" filter and a friendly empty state.
- A clearly labelled Close button, one scrollbar (the page behind is locked).

### Loading and navigation
- Opening `#top100` shows Top 100 and your saved card count right away (no Roulette / 0 flash).
- Space is held for the game while data loads, so the footer does not jump.
- Switching modes scrolls back to the top.
- Chart thumbnails shimmer while loading; the chart explains that only pulls add cards.
- The home link sits at the top left.

### Hub
- Bollywood's card copy matches the others; card titles have a shadow for contrast.
- The ✦ counter is labelled "stardust".

### Data
- K-pop: SEJEONG "Flower Way" now plays her own MV (it played a different artist's song of the same name).
