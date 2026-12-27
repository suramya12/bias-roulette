import assert from 'node:assert/strict';

// The picture of what a spin came to: 1080 x 1350, one large name, nothing of it outside, no request to anywhere.

const RESULTS = [
  { side: 'kpop', name: 'IU', song: 'Good Day' },
  { side: 'pop', name: 'Red Hot Chili Peppers', song: 'Supercalifragilisticexpialidocious and the long way down to the sea (Official Video)' },
  { side: 'anime', name: 'That Time I Got Reincarnated as a Slime', song: 'Nameless story', by: 'Takuma Terashima' },
  { side: 'bollywood', name: 'A. R. Rahman', song: 'Tere Bina', by: 'A. R. Rahman, Murtuza Khan, Qadir Khan and a choir with a name that is far too long for one line' },
];

export default [{
  name: 'share: a result as a picture',
  seconds: 5,
  async run({ evaluate, navigate, until, badResponses, strangers }) {
    await navigate('');
    await until('document.querySelector(".band .count")?.textContent');
    for (const result of RESULTS) {
      const seen = await evaluate(`(async () => {
        // A built site has other file names: the page's own script leads to the picture.
        const files = [...document.scripts].map((s) => s.src).concat(performance.getEntriesByType('resource').map((r) => r.name));
        const { shareResult } = await import(files.find((name) => /share-card/.test(name)) ?? '/src/share-card.js');
        let saved, name;
        const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
        URL.createObjectURL = (blob) => { saved = blob; return make.call(URL, blob); };
        HTMLAnchorElement.prototype.click = function () { name = this.download; };
        let said;
        try { said = await shareResult(${JSON.stringify(result)}); } finally { URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; }
        const image = await createImageBitmap(saved), canvas = new OffscreenCanvas(image.width, image.height), ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const { data } = ctx.getImageData(0, 0, image.width, image.height);
        const at = (x, y) => [...data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
        const box = (from, to, is, side = 0) => {
          const found = { left: 1e9, right: -1, top: 1e9, bottom: -1 };
          for (let y = from; y < to; y++) for (let x = side; x < image.width - side; x++) if (is(at(x, y))) {
            found.left = Math.min(found.left, x); found.right = Math.max(found.right, x); found.top = Math.min(found.top, y); found.bottom = Math.max(found.bottom, y);
          }
          return found;
        };
        return { size: [image.width, image.height], type: saved.type, name, said, pointer: at(540, 1130), hub: at(540, 1238),
          large: box(120, 780, ([r]) => r < 60), song: box(820, 1096, ([r]) => r < 60), below: box(1318, 1346, ([r, g, b]) => Math.min(r, g, b) > 225, 250) }; // 250: between the edges of the hub
      })()`);
      assert.deepEqual([seen.size, seen.type, seen.name, seen.said], [[1080, 1350], 'image/png', `bias-roulette-${result.side}.png`, 'Picture saved.']);
      assert.deepEqual(seen.pointer, seen.hub, `${result.name}: the pointer has the colour of the side`);
      assert.ok(seen.large.left >= 48 && seen.large.right <= 1080 - 48, `${result.name}: whole, ${JSON.stringify(seen.large)}`);
      assert.ok(seen.large.bottom - seen.large.top > 260 && seen.large.bottom < 779, `${result.name}: large, and clear of the song, ${JSON.stringify(seen.large)}`);
      assert.ok(seen.song.right - seen.song.left > 200 && seen.song.left >= 48 && seen.song.right <= 1080 - 48, `${result.name}: the song is whole, ${JSON.stringify(seen.song)}`);
      assert.ok(seen.song.bottom < 1095, `${result.name}: and stands above the dial, ${JSON.stringify(seen.song)}`);
      assert.equal(seen.below.right, -1, 'this copy of the game has no address that a friend could open');
    }
    assert.deepEqual([badResponses, [...strangers]], [[], []], 'nothing is sent anywhere');
  },
}, {
  name: 'share: the words on the hub stay inside it, in the picture of a spin and in that of a cup',
  seconds: 5,
  async run({ evaluate, navigate, until }) {
    await navigate('kpop/#roulette'); // a page that may read all the scripts
    await until('document.querySelector(".hint")?.textContent');
    const seen = await evaluate(`(async () => {
      const { ACCENTS, drawDial, newPage } = await import('/src/share-picture.js'), out = [];
      for (const [side, word] of [['kpop', 'K-pop'], ['pop', 'Cup of 26 December'], ['bollywood', 'Cup of 30 September'], ['anime', 'Cup of 32 songs from every side']]) for (const address of ['', 'suramya12.github.io/bias-roulette/bollywood']) {
        const ctx = await newPage(), accent = ACCENTS[side].match(/\\w\\w/g).map((hex) => parseInt(hex, 16));
        drawDial(ctx, { word, address, side });
        const { data } = ctx.getImageData(0, 0, 1080, 1350), far = (x, y) => Math.max(...accent.map((v, i) => Math.abs(v - data[(y * 1080 + x) * 4 + i])));
        let near = 1e9, text = 0;
        for (let y = 1236; y < 1350; y++) {
          const half = Math.sqrt(1196 ** 2 - (1124 + 1300 - y) ** 2), left = Math.max(0, Math.ceil(540 - half) + 3), right = Math.min(1079, Math.floor(540 + half) - 3);
          for (let x = left; x <= right; x++) if (far(x, y) > 90) { text++; near = Math.min(near, half < 540 ? x - left : 1e9, half < 540 ? right - x : 1e9); }
        }
        out.push({ word, address, near, text });
      }
      return out;
    })()`);
    for (const { word, address, near, text } of seen) assert.ok(text > 500 && near >= 8, `${word}, ${address}: ${text} pixels of text, ${near} px from the edge of the hub`);
  },
}];
