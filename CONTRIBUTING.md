# Contributing

You want to say that a song is wrong or missing, and nothing more? [This form](https://github.com/suramya12/bias-roulette/issues/new?template=song.yml) is enough. Everything else is on this page.

- [Set up](#set-up)
- [The checks](#the-checks)
- [Where things are](#where-things-are)
- [Add a song](#add-a-song)
- [Add an artist](#add-an-artist)
- [Add a photo](#add-a-photo)
- [Add a set](#add-a-set)
- [What `check:data` says](#what-checkdata-says)
- [After a music update](#after-a-music-update)
- [Write a mode](#write-a-mode)
- [What must never break](#what-must-never-break)
- [Make a release](#make-a-release)

## Set up

You need [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 22 or newer.

```sh
git clone https://github.com/suramya12/bias-roulette.git
cd bias-roulette
npm start
```

Open the address it prints. If PowerShell answers that running scripts is disabled, write `npm.cmd` in place of `npm`, here and in all that follows.

The game is plain HTML, CSS and JavaScript modules: change a file, reload the page. There is nothing to compile.

`npm ci` is only for the browser checks. It installs one package, axe-core, which tests accessibility. The browser checks also need Chrome; `CHROME_PATH` names it when it is not in the usual place.

## The checks

GitHub runs all of them for every pull request. On your computer:

| Command | What it checks | Takes about |
|---|---|---|
| `npm test` | The rules of the game, the scripts, the build, and that every path and command in these documents exists | half a minute |
| `npm run check:data` | Whether the songs can be published | 5 seconds |
| `npm run test:browser` | Every screen in Chrome, phone to desktop. `-- --only cup` runs the parts with "cup" in the name, `-- --built` checks the built site | 5 minutes |
| `npm run test:cup` | Whole cups, played in Chrome. With `AXE_PATH=node_modules/axe-core/axe.min.js` it looks at accessibility too | 2 minutes |
| `npm run test:offline` | The built site without a connection, and how much a visit loads | 5 minutes |

`npm test` is enough while you work. Before a pull request, run the one that covers what you changed. The companion has [its own tests](companion/README.md#tests).

No test may contact YouTube. A stand-in plays the videos.

A few checks measure time, and a busy computer can fail them. Run that one again alone. `TIME_FACTOR=3` in front of a command gives it three times as long (in PowerShell `$env:TIME_FACTOR=3` on a line before it); GitHub's machines get four times as long by themselves.

## Where things are

| Path | What it is |
|---|---|
| `index.html`, `landing.css`, `landing.js` | The home page |
| `pop/src/`, `pop/styles.css` | The game. All four sides run on it, not only Pop |
| `pop/src/modes.js` | The list of modes, and what each of them must do |
| `kpop/`, `pop/`, `anime/`, `bollywood/` | One folder a side: the page, its `entry.js` with the settings, and its data |
| `src/` | What the home page and the game share: look, typeface, sound, saved progress, cup of the day |
| `data/` | The sources of the K-pop side, the sets, and the numbers on the home page |
| `scripts/` | Everything that is run by hand: server, build, data, pictures, release |
| `scripts/pwa/` | The build, and the copy of the site that works without a connection |
| `tests/` | Tests. Some stand next to the code they test |
| `companion/` | The optional program that saves songs on your own computer |
| `art/` | Illustrated covers of an older version. No page loads them |

Files that a script writes say so in their first line, or are named here: `*/data/data.json`, `kpop/data/portraits.json`, `anime/data/catalog.json`, `anime/data/runtime.json`, `data/videos.json`, `data/dropped.json`, `data/video-ids.json`, `data/photo-weights.json`, `data/landing.json`, `data/sets.json`, `REVIEW.md` and `DROPPED.md`. Never edit those by hand: the next run would undo it.

## Add a song

A song needs an **official video**: on the channel of the artist, the label, the film or the distributor. The music video comes first, then an official performance video, then an official lyric video or visualizer. Teasers, dance practices, concert recordings, fan uploads and covers do not count. [Songs left out](docs/songs-left-out.md) lists what was looked for already.

The scripts ask YouTube slowly, one page after the other. Let them, and run one at a time.

### K-pop

1. In `data/roster.json`, add the title to the `songs` of its group. A solo song goes to the `solo` list of the idol further down, a song of a sub-unit to `sets`.
2. Find the video and count its views:

   ```sh
   npm run resolve
   npm run kpop:views
   npm run data:kpop
   ```

3. Look the song up in `REVIEW.md`. Is it the right video? If not, or if nothing was found, name the video in `data/overrides.json` and run the three commands again:

   ```json
   "IVE | LOVE DIVE": "https://youtu.be/Y8JFxS1HlDo"
   ```

`resolve` uses [yt-dlp](https://github.com/yt-dlp/yt-dlp) when it is installed (`pip install yt-dlp`) and reads YouTube's pages without it.

### Pop & Latin

1. Add a line to `pop/data/catalog.json`, one for each song:

   ```text
   {"id":"dSSWmwxXfXQ","t":"Let Me Go","by":"Benson Boone","y":2022,"kind":"mv","ch":"BensonBooneVEVO","v":4000000},
   ```

   `id` (of the video), `t` (title) and `by` (artist) are required. `with` names other lead artists, `y` is the year, `kind` is `mv`, `performance`, `special`, `lyric` or `visualizer`, `ch` the channel, `v` the views on the day you looked.
2. Bring in the numbers, and check:

   ```sh
   npm run pop:resolve
   npm run pop:audit
   ```

The first run on a new clone reads some hundred pages of kworb.net; they are kept in `pop/.cache/`. **Never remove a line, and never change its `id`**: a card somebody has won is stored under it.

### Anime

1. Add a line at the end of `anime/data/seeds/themes.txt`: artist, song, show, `OP`, `ED` or `IN` (opening, ending, insert song), year.

   ```text
   LiSA | Rising Hope | The Irregular at Magic High School | OP | 2014
   ```

   Animated music videos go into `animated-mv.txt`, songs of films into `animated-film.txt`, in the same folder.
2. Find the video:

   ```sh
   npm run anime:resolve -- --trust-catalog
   npm run data:anime-engine
   ```

   **Do not forget `--trust-catalog`** on a new clone. Without it every song is searched again, which takes hours.
   If you know the official video, put its id at the end of the line (`| yt ARj1adoUoEU`). Then nothing is searched.
3. Look the song up in `anime/REVIEW.md`.

### Bollywood

1. Add a line at the end of `bollywood/data/seeds.csv`. The columns are deck (always `STARS`), star, song, film, year, singers, composer, and everybody on screen. Fields with a comma stand in quotes.

   ```csv
   STARS,Deepika Padukone,Ishq Jaisa Kuch,Fighter,2024,"Vishal Dadlani, Shilpa Rao",Vishal-Shekhar,"Hrithik Roshan, Deepika Padukone"
   ```

2. Find the video: `npm run bollywood:resolve`. Only new lines are searched. If you know the official video, add a line to `bollywood/data/picks.csv` first, and nothing is searched.
3. Look the song up in `bollywood/REVIEW.md`.

### Then, on every side

```sh
npm run landing
npm run check:data
npm start
```

`landing` counts the songs for the home page and the README, `check:data` says whether all is well. Find the song in the game (Collection, search) and play it once.

## Add an artist

An artist, a show or a star belongs here with at least one official video of 50 million views, or 20 million if it came out since January 2025. A Bollywood star needs at least 3 songs with a video.

| Side | Where |
|---|---|
| K-pop | A line in `idols` of `data/roster.json`: `{"name":"Winter","group":"ae"}`. `group` is the `id` of a line in `groups`; add one there first if the group is new, with its name, colour and songs |
| Pop & Latin | A line in `ROSTER` of `pop/scripts/roster.mjs`: name, title of the English Wikipedia article, options (`{ latin: 1 }`, `{ bands: ['No Doubt'] }`) |
| Anime | Nothing extra. The show in a song's line is the name on the dial |
| Bollywood | A line in `bollywood/data/seeds.csv` for each of their songs, at least 3. The star in these lines is the name on the dial |

Then go on as for a song. A Bollywood star with fewer than 3 songs is left off the dial, and `check:data` does not mention it: `bollywood/REVIEW.md` lists such stars under "Dropped artists".

**Never rename an artist**: people have the card under the old name.

## Add a photo

Photos are freely licensed pictures from Wikimedia Commons, and each names its photographer and its licence. The scripts take the picture of the person's English Wikipedia article. Shows have no photo; an artist without one is shown by their song titles.

| Side | Find photos | When it is the wrong one |
|---|---|---|
| K-pop | `npm run portraits`, then `npm run data:kpop` | Name the article in `TITLE`, at the top of `scripts/portraits.mjs` |
| Pop & Latin | `npm run pop:portraits -- --missing` | Name the file in `FILE`, at the top of `pop/scripts/portraits.mjs` |
| Bollywood | `npm run bollywood:portraits` | Name the article in `article`, at the top of `bollywood/scripts/portraits.mjs` |

On the Pop side `--missing` asks only for artists without a photo. The others ask for everybody, slowly, one after the other: about half an hour for K-pop. Each writes the whole file again, so read `git diff` before you commit. A photo that changed on Wikipedia changes here too, and one is missing when Wikipedia did not answer. Keep the lines of your artist, and put back the others with `git checkout -p`.

Then, on every side:

```sh
npm run photos
npm run check:data
```

`photos` asks Wikimedia how much each new photo weighs, because a visitor should not wait for a heavy one before the first video. `npm run photos:lighter` looks for a lighter one of the same artist on Wikidata and the other Wikipedias. Look at each photo it finds; in `data/lighter-photos.json` you can choose another one, or `null` to keep the old one. Then run `npm run data:kpop` and `npm run photos` again.

## Add a set

A set is a list of songs to complete in the Collection. Add it to `data/sets-source.json`:

```text
{
  "id": "kpop-out-in-july",
  "side": "kpop",
  "name": "Out in July",
  "blurb": "Songs that came out in July",
  "songs": [
    { "side": "kpop", "artist": "SHINee", "song": "Lucifer", "id": "Dww9UjJ4Dt8" },
    ...
  ]
}
```

A set has at least 5 songs. `side` is `bridge` for a set across several sides. `blurb` states a fact that is true of every song in it. Then `npm run sets` and `npm run check:data`. A song that nobody can win stops the script, which names it. Never change the `id` of a set.

## What `check:data` says

It needs no internet. A line that starts with a side is something to mend. The word after the side says what it is about:

| Word | What is wrong | What to do |
|---|---|---|
| videos | An id is no YouTube id, or two songs have the same video | Correct the source file and run the side's script again |
| titles | "(Official Video)", "M/V" or a channel's name is in a title | Write the title as the artist writes it |
| names | A song without an artist, two artists with one name, or an artist without a song | Correct the source file |
| photos | A photo without its photographer, licence or page, or one whose weight is not known | Run the photo script again, or leave the photo out. For the weight, `npm run photos` |
| sets | A song in a set cannot be won | Choose another one in `data/sets-source.json` |
| cards | A song or an artist of the last release is gone. Somebody has that card | Put it back. If the video was replaced by a better upload, keep the old id |
| counts | The home page shows old numbers | `npm run landing` |
| weight | A first visit loads more than 260 KB, photo included | Something large was added to the first screen |

A line that starts with "Note" is worth knowing and stops nothing. The last line is "The data is fit to be published." or the number of things to mend.

## After a music update

These bring everything up to date that depends on the songs. Together they take less than five minutes.

```sh
npm run sets
npm run landing
npm run photos
npm run check:data
npm run pictures
npm test
```

- `landing` writes the numbers of songs and artists into `data/landing.json` and `README.md`. Nobody has to remember a number.
- `photos` asks Wikimedia about new photos only, about one a second. After hundreds of new artists it needs some minutes more.
- `pictures` takes the pictures in `docs/` from a fresh build. Look at them before you commit.
- `npm run left-out -- FOLDER 2026-12-26` writes [the list of songs left out](docs/songs-left-out.md). `FOLDER` holds a `coverage.csv` for each side, and the date is the last day that was looked at.

### How the music of 2.0.0 was gathered

The aim: every song with an official video, from an artist's first release to 26 December 2026. For each artist two lists were compared with the game, the videos on the official channel and an independent discography (MusicBrainz, Wikipedia or the artist's site). Every new video was then checked for five things: it exists, it may be shown on other sites, the channel is official, title and artist are right, and when it came out. When in doubt a song was left out, because a wrong video is worse than a missing one.

What was found and not added is in [Songs left out](docs/songs-left-out.md), and so is what is not finished.

## Write a mode

Spin, Cup, Top 100 and Collection are modes. Each is one object with an `id`, a `label` and three functions, and two lines in `pop/src/modes.js` add it: an `import` at the top and one line at the end. The header, the address and the page need no change. `pop/modes.test.mjs` names the modes the page has, so add yours there too.

```js
// pop/src/first-letters.js
export const firstLettersMode = {
  id: 'letters', label: 'Letters',
  mount(section, context) {                      // once, when it is opened for the first time
    const line = document.createElement('p');
    section.append(line);
    context.allSongs().then(
      (songs) => { line.textContent = `${songs.length} songs to guess`; },
      () => { line.textContent = 'The songs did not load.'; });
  },
  resume(payload) {},                            // on screen again; payload is what follows #letters=
  stop() {},                                     // left: stop timers, sound and motion
};
```

`context` is all a mode gets. What you need most:

- `context.deck.artists` and `context.top`, the artists on the dial and the Top 100, are there from the start.
- `context.songsOf(artist)` and `context.allSongs()` give promises, because the page loads most songs later. Without a connection they fail: say so in one line, with one way to try again.
- `context.wheel.pool()` gives the artists the visitor wants to draw from: all, or those of *My wheel*.
- `context.win(kind, id)` puts a card into the Collection.
- `context.createPlayer(host, { onPlay, onEnd, onFail, onBlocked })` is the only way to show a video.

The comment at the top of [`pop/src/modes.js`](pop/src/modes.js) describes all of it, and `pop/modes.test.mjs` holds it in place. Look at `pop/src/top100.js` for a whole one. Put text into the page with `textContent`, never as HTML. A mode has to work with the keyboard, at a width of 320 pixels and with reduced motion.

## What must never break

**Saved cards.** They are in the visitor's browser and nowhere else, stored by the id of the video and the name of the artist. Never remove or rename one. The names under which they are stored begin with `kpop`, `encore` (Pop & Latin), `anime` and `bolly`, and stay as they are. `tests/progress.test.mjs` opens what a visitor of 1.2.0 had.

**Links people have sent.** A cup's link (`#cup=1.s.`, then its songs and choices), `#cup=today`, `#top100` and the other addresses must open the same thing for ever. A new form of the cup link gets a new number in place of the 1.

**YouTube's rules for its player.** The source is YouTube's [Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality).

- The player is at least 200 by 200 pixels, and nothing lies over it, not even a button.
- A video starts by itself only while more than half of the player is in view, and only one at a time.
- A picture that starts a video is at least 120 by 70 pixels.

`pop/src/player.js` keeps to them for every mode.

**Privacy.** The site has no server of its own, sets no cookies and counts nobody. It contacts YouTube for videos and their pictures, Wikimedia for photos, and nobody else.

**Weight.** A visitor loads at most 260 KB up to the first video of a spin, the photo included, also with 10,000 songs on a side.

**No downloads on the site.** Saving songs is only in the companion, which people run themselves. The public site does not mention it.

## Make a release

1. Set the version: `npm version 2.1.0 --no-git-tag-version`, and the same number in `src/version.js`.
2. In `CHANGELOG.md`, turn "Unreleased" into `## 2.1.0 (2027-02-01)`. That part becomes the text of the release; what each file of the release is for is added below it. **The date stands there and nowhere else**: if the day changes, change that line.
3. Commit, and rehearse: `npm run release v2.1.0`. It writes the files of the release to `.cache/release` and publishes nothing.
4. Merge to `main`. When all checks have passed, GitHub puts the site online (Settings, Pages, Source: "GitHub Actions").
5. Push the tag `v2.1.0`. GitHub runs the checks again and prepares a draft under Releases. Read it, then publish it.
