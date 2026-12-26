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
        return { size: [image.width, image.height], type: saved.type, name, said, pointer: at(540, 850), hub: at(540, 985),
          large: box(150, 800, ([r]) => r < 60), song: box(1040, 1190, ([r, g, b]) => Math.min(r, g, b) > 225, 130) }; // between the edges of the hub
      })()`);
      assert.deepEqual([seen.size, seen.type, seen.name, seen.said], [[1080, 1350], 'image/png', `bias-roulette-${result.side}.png`, 'Picture saved.']);
      assert.deepEqual(seen.pointer, seen.hub, `${result.name}: the pointer has the colour of the side`);
      assert.ok(seen.large.left >= 48 && seen.large.right <= 1080 - 48, `${result.name}: whole, ${JSON.stringify(seen.large)}`);
      assert.ok(seen.large.bottom - seen.large.top > 260 && seen.large.bottom < 800, `${result.name}: large, and clear of the pointer, ${JSON.stringify(seen.large)}`);
      assert.ok(seen.song.right - seen.song.left > 200 && seen.song.left > 134 && seen.song.right < 946, `${result.name}: the song is whole, in the dial, ${JSON.stringify(seen.song)}`);
    }
    assert.deepEqual([badResponses, [...strangers]], [[], []], 'nothing is sent anywhere');
  },
}];
