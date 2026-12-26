# Changelog

## Unreleased

### Design
- A new interface on all four sides. One dial with every artist on it stands at the edge of the window, and one round button does what comes next. There are four places, always in the same order: Spin, Cup, Top 100, Collection. Light and dark follow the device.
- One press of Spin reaches the video: an artist, then one of their songs. The showdowns with finalists are in Settings. What you chose there before stays saved, but everybody starts with one spin.
- An artist without a photo is shown by their song titles, and the dial picks one of exactly these.
- The dial can be thrown, or turned to a name to choose that one. That artist is not added to the collection; the song the dial then picks is.
- Settings hold the round, sound, Keep playing, photo credits, and saving or restoring the collection.
- Top 100: large ranks, and the Spotify streams and video views behind each one in place of a score. The dial and the list are one thing: scroll and the dial follows, turn the dial and the list follows.
- Collection: what you won as pictures, the rest as a list of names. A name leads to Spin with the dial on it, and asks first when a showdown or a video is there. One search finds artists and songs, and every artist, song and set has a page with an address, so Back returns to the same place. A song of an artist who is not on the dial leads to its row in the Top 100.
- An artist's page has one action: a spin for one of their songs.
- Sets are in the Collection of each side, with their songs, won and not won. What is said of them is now a plain fact.
- "Save as a picture" is there from the first card on, and shows the dials of all four sides.
- Stage pictures, particles, confetti, the pull machine and foil cards are gone, and with them their files.

### Today's cup and your ranking
- Every day has one cup of eight songs, the same for everybody, and each day another side has it. The home page leads to it, then names your champion and counts the days in a row. The text to send names no song.
- Ranking, in the Collection: the songs you chose in cups, in your order. It is there from 20 choices in two cups on. A match that the dial decided does not count as your choice.
- The pictures of a spin, a cup and the collection share one style.
- A backup also holds your cups and the days in a row. When two browsers together have more than 40 cups of a side, the newest of both are kept and Settings says how many were left out.

### Without a connection
- The site keeps a copy of itself in the browser: every side you have opened starts, spins and shows the collection without a connection. Videos need one, and a line at the top says so.
- It can be installed from the browser as an app.
- The songs of a side come after its first video, and are kept too from then on. Before that, a side opens without a connection and shows its artists and its Top 100.

### Large catalogues
- A page loads its artists and its Top 100 first, the songs of an artist while the dial turns, and every other song after the first video. A first visit up to the video of a spin stays under 260 KB on every side, also with 10,000 songs. That includes the photo of the artist, not what YouTube sends.
- On a first visit a photo comes in a size of at most 55 KB until the first video plays, in Spin, the Cup and the Collection. An artist whose photo has none that light is shown by their song titles or their name until then. A match between two artists shows two photos, so a visit that begins with one takes up to 310 KB until it is on screen. A picture you save is drawn from the photo as it is.
- When songs do not come, Spin, the Cup and the Collection say so in one line, with one way to try again.
- When an artist has left the catalogue since the page was opened, Spin and the Collection say that the songs have changed and offer a reload. The Cup goes on without that artist.
- Shows with names of up to 100 letters fit: three lines among the finalists, and in the Cup a song's show and singers are there to the last word.
- On a phone on its side, a long title in the Cup takes its room from the video beside it, so that both choices stay in sight.
- `npm run check:data` tells whether the data of all four sides can be published.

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
