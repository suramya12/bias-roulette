# Bias Roulette

**Play it: <https://suramya12.github.io/bias-roulette/>**

A dial with hundreds of artists on it. Press Spin: it lands on one of them, then on one of their songs, and the music video plays in the page. It is free and needs no account.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/artist-dark.webp">
  <img src="docs/pictures/artist-light.webp" alt="The dial has landed on an artist: the name in large letters beside a photo, and the edge of the dial on the right" width="1280">
</picture>

<sub><!-- photos -->Photo of Lady Gaga: [Carlos M. Vazquez II](https://commons.wikimedia.org/wiki/File:Lady_Gaga_at_Joe_Biden's_inauguration_%28cropped_5%29.jpg), CC BY 2.0, cropped<!-- --></sub>

## Four sides

| Side | On the dial | Today |
|---|---|---|
| [K-pop](https://suramya12.github.io/bias-roulette/kpop/) | Idols, with the songs of their groups and their own | <!-- kpop -->624 idols, 9,253 songs<!-- --> |
| [Pop & Latin](https://suramya12.github.io/bias-roulette/pop/) | Artists, most of whom sing in English or Spanish | <!-- pop -->280 artists, 16,677 songs<!-- --> |
| [Anime](https://suramya12.github.io/bias-roulette/anime/) | Series and films, with their openings, endings and insert songs, and animated music videos | <!-- anime -->983 titles, 3,296 songs<!-- --> |
| [Bollywood](https://suramya12.github.io/bias-roulette/bollywood/) | Film stars, with the songs filmed on them | <!-- bollywood -->225 stars, 13,975 songs<!-- --> |

## What there is to do

**Spin.** One press picks an artist and a song. Press again and the dial stops within a second. You can also throw the dial, or turn it to a name and choose that one.

- *My wheel* has only the artists you put on it. *Unfinished only* leaves out those of whom you have every song.
- *Decide together* is for 2 to 12 people around one phone. Each names a song or an artist, and the dial decides.
- To find these, spin once. Then press the button under the video that says *All idols*, *All artists*, *All titles* or *All stars*, depending on the side.
- In Settings a spin can become a showdown between finalists, and *Keep spinning* goes on by itself when a video ends.

**Cup.** Two songs at a time, and you choose the one that stays. Send the finished cup to a friend: they play the same one and see where you agree. *Today's cup* has eight songs, the same for everybody, and a new one comes every day.

**Top 100.** The chart of each side, with the video views behind every place, and the Spotify streams on K-pop and Pop. Tap a song to play it.

**Collection.** Every artist and song the dial landed on, and what is still missing. Sets are lists of songs to complete. After a few cups there is also *Ranking*, your own order of the songs you chose.

<p>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/home-dark.webp"><img src="docs/pictures/home-light.webp" alt="Home page: four dials, one below the other" width="145"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/spin-dark.webp"><img src="docs/pictures/spin-light.webp" alt="Spin on a phone: the dial at rest" width="145"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/cup-dark.webp"><img src="docs/pictures/cup-light.webp" alt="Cup on a phone: two songs to choose from" width="145"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/top100-dark.webp"><img src="docs/pictures/top100-light.webp" alt="Top 100 on a phone: large ranks beside the dial" width="145"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/collection-dark.webp"><img src="docs/pictures/collection-light.webp" alt="Collection on a phone: what is won and what is missing" width="145"></picture>
</p>

Home, Spin, Cup, Top 100 and Collection on a phone. Drawn dials stand in for the stills of the videos. In the game you see the real ones.

## Keep it on your phone

The site can be installed: *Add to Home Screen* or *Install* in the browser's menu. A side where a video has played once also works without a connection. Only videos and photos need one.

Your collection is saved in your browser and nowhere else. To take it to another device, use *Save to a file* in Settings here, and *Restore from a file* there.

## Run it at home

With [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 22 or newer:

```sh
git clone https://github.com/suramya12/bias-roulette.git
cd bias-roulette
npm start
```

Open the address it prints. There is nothing to install first. If PowerShell answers that running scripts is disabled, write `npm.cmd` in place of `npm`. `npm run lan` in place of `npm start` also prints an address for a phone on the same Wi-Fi.

To put it on a server of your own, run `npm run build` and publish the folder `.cache/site`. Any web server will do.

## More

- **A song is wrong or missing, or something does not work:** [tell us](https://github.com/suramya12/bias-roulette/issues/new/choose)
- **Add a song, an artist or a set, or change the game:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Which songs are not here, and why:** [Songs left out](docs/songs-left-out.md)
- **Each side's data:** [K-pop](kpop/README.md), [Pop & Latin](pop/README.md), [Anime](anime/README.md), [Bollywood](bollywood/README.md)
- **Save songs on your own computer:** [the companion](companion/README.md), an optional program you run yourself
- **What is new:** [CHANGELOG.md](CHANGELOG.md)
- **Report a security problem:** [SECURITY.md](SECURITY.md)

## Whose is what

A fan project, not affiliated with any artist, label or studio. The videos play in YouTube's own player. Photos are from Wikimedia Commons, and the game names each photographer. Streams and views come from [kworb.net](https://kworb.net/) and YouTube.

The code is under the MIT licence. Artwork, photos and song data are not: [LICENSE](LICENSE) says what that means.
