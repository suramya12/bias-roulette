import test from 'node:test';
import assert from 'node:assert/strict';
import { CREDIT_HOSTS, IMAGE_HOSTS, isCardArtPath, isVideoId, photoAt, safeUrl, videoThumbnail } from '../src/validation.js';
import { lightest } from '../scripts/photo-weights.mjs';

globalThis.matchMedia = () => ({ matches: false });

Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });

test('video IDs and thumbnails only accept 11 ASCII letters, digits, underscores or hyphens', () => {
  assert.equal(isVideoId('Abcd_123-XY'), true);
  assert.equal(videoThumbnail('Abcd_123-XY', 'mqdefault'), 'https://i.ytimg.com/vi/Abcd_123-XY/mqdefault.jpg');
  for (const value of [null, 12345678901, ['Abcd_123-XY'], 'Abcd_123-X', 'Abcd_123-XYZ', 'Abcd!123-XY', 'Abcd_123-XY\n']) {
    assert.equal(isVideoId(value), false);
    assert.equal(videoThumbnail(value), null);
  }
});

test('a photo in another width: from a thumbnail, from the original, and from a page of a TIFF', () => {
  const at = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/9px-A_%28b%29.jpg';
  assert.equal(photoAt(`${at}/960px-9px-A_%28b%29.jpg`, 330), `${at}/330px-9px-A_%28b%29.jpg`);
  assert.equal(photoAt('https://upload.wikimedia.org/wikipedia/commons/a/ab/A_%28b%29.png', 250), 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/A_%28b%29.png/250px-A_%28b%29.png');
  assert.equal(photoAt('https://thumb.wikimedia.org/wikipedia/commons/thumb/f/ff/A.tif/lossy-page1-960px-A.tif.jpg', 500), 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/ff/A.tif/lossy-page1-500px-A.tif.jpg');
});

test('of every photo the largest size that is light enough is taken, or none', async () => {
  const img = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/A.jpg';
  const kb = (sizes) => ({ pause: 0, fetchImpl: async (url) => { const size = sizes[String(url).match(/(\d+)px-/)?.[1] ?? 'own']; return new Response(null, { status: size ? 200 : 404, headers: size ? { 'content-length': String(size * 1024) } : {} }); } });
  assert.deepEqual(await lightest(img, kb({ 500: 55, 330: 30 })), [500, 55]);
  assert.deepEqual(await lightest(img, kb({ 500: 55.1, 330: 30.2 })), [330, 31]);
  assert.deepEqual(await lightest(img, kb({ own: 50, 330: 30 })), [0, 50], 'the photo itself is less than 500 wide');
  assert.deepEqual(await lightest(img, kb({ own: 163, 330: 20 })), [330, 20]);
  assert.equal(await lightest(img, kb({ own: 900, 500: 345, 330: 174, 250: 40 })), null, 'the titles rather than a blur');
});

test('image and credit URLs require HTTPS and an exact allow-listed host', () => {
  const image = 'https://i.ytimg.com/vi/Abcd_123-XY/hqdefault.jpg';
  const credit = 'https://commons.wikimedia.org/wiki/File:Artist.jpg';
  assert.equal(safeUrl(image, IMAGE_HOSTS), image);
  assert.equal(safeUrl(credit, CREDIT_HOSTS), credit);
  assert.equal(safeUrl(credit, IMAGE_HOSTS), null);
  for (const value of [null, '/photo.png', 'http://i.ytimg.com/x', 'https://i.ytimg.com.example.test/x', 'https://example.test/x']) {
    assert.equal(safeUrl(value, IMAGE_HOSTS), null);
  }
});

test('card art paths use the song or idol directory and a relative WebP filename', () => {
  assert.equal(isCardArtPath('art/song/a.b_2-C.webp'), true);
  assert.equal(isCardArtPath('art/idol/x.webp'), true);
  for (const value of [null, '/art/song/x.webp', 'art/other/x.webp', 'art/song/s/x.webp', 'art/song/x.webp?q=1', 'art/idol/x.png']) {
    assert.equal(isCardArtPath(value), false);
  }
});

test('Pop restores only its two own boolean autoplay flags', async () => {
  const { normalizeAutoplay } = await import('../pop/src/settings.js');
  assert.deepEqual(normalizeAutoplay({ on: true, same: false, extra: true }), { on: true, same: false });
  assert.deepEqual(normalizeAutoplay({ on: 'true', same: 1 }), { on: false, same: false });
  assert.deepEqual(normalizeAutoplay(Object.create({ on: true })), { on: false, same: false });
  assert.deepEqual(normalizeAutoplay(null), { on: false, same: false });
});
