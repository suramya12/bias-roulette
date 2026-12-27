// Who sings what: a wheel holds only songs its idol is on. The facts stand in data/roster.json (members, time, released, singers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { actOf, idolSongs, singsOn, songKey } from '../src/catalog.js';

const roster = JSON.parse(await readFile(new URL('../data/roster.json', import.meta.url), 'utf8'));
const byName = new Map(roster.idols.map((i) => [i.name, i]));
const isGroupWheel = (r, idol) => { const g = r.groups.find((x) => x.id === idol.group); return g.label !== 'Solo' && (idol.name === g.act || idol.name === g.label); };

/** Songs of sub-units and projects on the wheels of people who are not in them. */
function strangers(r) {
  const sets = new Map(Object.values(r.sets).map((s) => [s.artist, s]));
  const wrong = [];
  for (const idol of r.idols) {
    const own = r.groups.filter((g) => g.id === idol.group || idol.also?.includes(g.id)).map((g) => g.act); // a set may stand beside the whole group of the same name
    for (const { artist, title } of idolSongs(r, idol)) {
      const set = sets.get(artist);
      if (!set || own.includes(artist) || set.members.includes(idol.name) || set.singers?.[title]?.includes(idol.name) || (set.of === idol.group && isGroupWheel(r, idol))) continue;
      wrong.push(`${idol.name}: ${artist} | ${title}`);
    }
  }
  return wrong;
}

test('every sub-unit and project names its members, and they are idols of the roster', () => {
  for (const [id, set] of Object.entries(roster.sets)) {
    assert.ok(Array.isArray(set.members), `set "${id}" has a member list`);
    for (const name of set.members) assert.ok(byName.has(name), `set "${id}": "${name}" is on the roster`);
    if (set.of) assert.ok(roster.groups.some((g) => g.id === set.of), `set "${id}": group "${set.of}" exists`);
  }
});

test('a sub-unit\'s songs stand only on the wheels of its members', () => {
  assert.deepEqual(strangers(roster), []);
});

test('that check notices a stranger, by the set and by a solo entry', () => {
  const small = (extra) => ({
    groups: [{ id: 'g', act: 'G', label: 'G', songs: ['A'] }],
    sets: { duo: { artist: 'Duo', of: 'g', members: ['One'], songs: ['D'] } },
    idols: [{ name: 'One', group: 'g', also: ['duo'] }, { name: 'G', group: 'g', also: ['duo'] }, { name: 'Two', group: 'g', ...extra }],
  });
  assert.deepEqual(strangers(small({})), []);
  assert.deepEqual(strangers(small({ also: ['duo'] })), ['Two: Duo | D']);
  assert.deepEqual(strangers(small({ solo: [{ artist: 'Duo', songs: ['D'] }] })), ['Two: Duo | D']);
});

test('an idol who came later or left has only the songs of their own time', () => {
  for (const idol of roster.idols) {
    for (const [id, spans] of Object.entries(idol.time || {})) {
      const act = actOf(roster, id);
      assert.ok(act, `${idol.name}: act "${id}" exists`);
      assert.ok(id === idol.group || idol.also?.includes(id), `${idol.name} was in "${id}"`);
      for (const [from, until] of spans) {
        for (const day of [from, until]) assert.ok(day === null || /^\d{4}-\d\d-\d\d$/.test(day), `${idol.name} in ${id}: ${day}`);
        assert.ok(!from || !until || from < until, `${idol.name} in ${id}: from before until`);
      }
      // singsOn throws where a date is missing or too vague, so a new song of such an act needs its day here
      for (const title of act.songs) assert.doesNotThrow(() => singsOn(roster, idol, id, title));
    }
  }
});

test('the singers of a song are on the roster and the song exists', () => {
  for (const act of [...roster.groups, ...Object.values(roster.sets)]) {
    for (const [title, names] of Object.entries(act.singers || {})) {
      assert.ok(act.songs.includes(title), `${act.act || act.artist} | ${title} exists`);
      for (const name of names) assert.ok(byName.has(name), `${act.act || act.artist} | ${title}: "${name}" is on the roster`);
    }
  }
});

test('time and singers decide song by song', () => {
  const r = {
    groups: [{ id: 'g', act: 'G', label: 'G', songs: ['Old', 'New', 'Pair'], released: { Old: '2015', New: '2019-06-02' }, singers: { Pair: ['Left'] } }],
    sets: {},
    idols: [{ name: 'Left', group: 'g', time: { g: [[null, '2019-06-01']] } }, { name: 'Joined', group: 'g', time: { g: [['2019-06-01', null]] } }, { name: 'Always', group: 'g' }, { name: 'G', group: 'g' }],
  };
  const keys = (i) => idolSongs(r, r.idols[i]).map((s) => s.key);
  assert.deepEqual(keys(0), [songKey('G', 'Old'), songKey('G', 'Pair')]);
  assert.deepEqual(keys(1), [songKey('G', 'New')]);
  assert.deepEqual(keys(2), [songKey('G', 'Old'), songKey('G', 'New')]);
  assert.deepEqual(keys(3).length, 3);
  r.groups[0].released.New = '2019';
  assert.throws(() => idolSongs(r, r.idols[0]), /line-up change/);
  delete r.groups[0].released.New;
  assert.throws(() => idolSongs(r, r.idols[0]), /no release date/);
});

test('the wheels that were wrong stay right', () => {
  const has = (name, artist) => idolSongs(roster, byName.get(name)).filter((s) => s.artist === artist).map((s) => s.title);
  assert.ok(!has('Junsu', 'TVXQ!').includes('Catch Me') && has('Junsu', 'TVXQ!').includes('MIROTIC'));
  assert.ok(has('Yunho', 'TVXQ!').includes('Catch Me'));
  assert.equal(has('Heechul', 'SUPER JUNIOR-K.R.Y.').length, 0);
  assert.ok(has('Yesung', 'SUPER JUNIOR-K.R.Y.').length > 0);
  const away = has('Yanan', 'PENTAGON'); // two breaks, then gone for good in February 2022
  assert.deepEqual(['Naughty boy', 'Dr. BeBe', 'Basquiat', 'Shh'].filter((x) => away.includes(x)), []);
  assert.deepEqual(['Shine', 'Humph!', 'Daisy', "Feelin' Like"].filter((x) => !away.includes(x)), []);
});

test('a member who was away has not the songs made without them', () => {
  const has = (name, artist) => new Set(idolSongs(roster, byName.get(name)).filter((s) => s.artist === artist).map((s) => s.title));
  const away = [ // name, act, songs without them, songs with them
    ['Lay', 'EXO', ['Ko Ko Bop', 'Power', 'Obsession', 'Tempo', 'Cream Soda'], ['Growl', 'Monster', "Don't Fight The Feeling", 'Crown']],
    ['Xiumin', 'EXO', ['Obsession', 'Crown'], ['Tempo', 'Cream Soda']], ['Suho', 'EXO', ["Don't Fight The Feeling"], ['Obsession', 'Cream Soda']],
    ['Kangin', 'SUPER JUNIOR', ['Bonamana', 'No Other', 'Mr. Simple', 'A-CHA', 'Black Suit'], ['Sorry, Sorry', 'Sexy, Free & Single', 'Mamacita', 'Devil']],
    ['Yesung', 'SUPER JUNIOR', ['Mamacita', 'Evanesce', 'THIS IS LOVE'], ['Mr. Simple', 'Devil', 'Black Suit']],
    ['Heechul', 'SUPER JUNIOR', ['Sexy, Free & Single'], ['Mr. Simple', 'Mamacita']], ['Kyuhyun', 'SUPER JUNIOR', ['Black Suit', 'Lo Siento'], ['Devil', 'SUPER Clap']],
    ['HaSeul', 'LOONA', ['So What', 'Why Not?'], ['Butterfly', 'PTT (Paint The Town)']], ['Shownu', 'MONSTA X', ['Rush Hour', 'LOVE'], ['GAMBLER', 'N the Front']],
    ['Solji', 'EXID', ['Night Rather Than Day'], ['DDD']], ['Rami', 'BABYMONSTER', ['WE GO UP'], ['SHEESH']], ['Lia', 'ITZY', ['UNTOUCHABLE'], ['CAKE', 'GOLD']],
  ];
  for (const [name, artist, no, yes] of away) {
    const songs = has(name, artist);
    assert.deepEqual([no.filter((t) => songs.has(t)), yes.filter((t) => !songs.has(t))], [[], []], `${name}: ${artist}`);
  }
});

test('a member has the songs of an earlier group too', () => {
  const count = (name, artist) => idolSongs(roster, byName.get(name)).filter((s) => s.artist === artist).length;
  const all = (id) => (roster.sets[id] || roster.groups.find((g) => g.id === id)).songs.length;
  for (const name of roster.sets.wannaone.members) assert.equal(count(name, 'Wanna One'), all('wannaone'), name);
  assert.ok(['Daehwi', 'Bae Jin Young'].every((n) => roster.sets.wannaone.members.includes(n)));
  for (const name of ['UJi', 'Kang Hyeyeon']) assert.equal(count(name, 'BESTie'), all('bestie'), name);
  assert.ok(count('TAEYANG', 'BIGBANG') > 30);
  const winwin = idolSongs(roster, byName.get('Winwin')).filter((s) => s.artist === 'NCT 127').map((s) => s.title);
  assert.ok(winwin.includes('Cherry Bomb') && winwin.includes('Regular') && !winwin.includes('Simon Says') && !winwin.includes('Superhuman'));
});

test('a song by a part of a group is only on the wheels of those who sing it', () => {
  const on = (act, title) => roster.idols.filter((i) => idolSongs(roster, i).some((s) => s.key === songKey(act, title))).map((i) => i.name).sort();
  assert.deepEqual(on('BTS', 'Euphoria'), ['BTS', 'Jungkook'].filter((n) => byName.has(n)));
  assert.deepEqual(on('WINNER', "I'M YOUNG"), ['Nam Taehyun', 'WINNER'].filter((n) => byName.has(n)));
  const adult = on('TREASURE', 'THE WAY TO');
  for (const rapper of ['Choi Hyunsuk', 'Yoshi', 'Haruto']) assert.ok(!adult.includes(rapper), rapper);
  assert.ok(adult.includes('Junkyu') && adult.includes('Asahi'));
  assert.deepEqual(on('THE BOYZ', 'Passion Fruit'), ['Sunwoo', 'THE BOYZ']);
  assert.deepEqual(on('THE BOYZ', 'Rat In The Trap'), ['Jacob', 'Kevin', 'New', 'THE BOYZ']);
  assert.deepEqual(on('THE BOYZ', 'Honey'), ['Sunwoo', 'THE BOYZ']);
  assert.ok(!on('EXO', 'MAMA').includes('Xiumin'), "the video of MAMA is EXO-K's");
});

test('a guest or partner has the joint song on their own wheel, and a namesake has not', () => {
  const on = (artist, title) => roster.idols.filter((i) => idolSongs(roster, i).some((s) => s.artist === artist && s.title === title)).map((i) => i.name);
  const guests = [['Davichi', 'We were in love', 'Jiyeon'], ['2NE1', 'LOLLIPOP', 'T.O.P'], ['Lee Young Ji', 'Small girl', 'D.O.'], ['Crush', 'Oasis', 'Zico'],
    ['ZICO', 'Summer Hate', 'Rain'], ['Jay Park', 'Gimme A Minute', 'Chungha'], ['Rain', 'MAGNETIC', 'Jackson'], ['aespa', 'Beautiful Christmas', 'Irene'],
    ['ITZY', 'Like Magic', 'Felix'], ['SOYOU', 'ALOHA', 'Bora'], ['WONWOO X MINGYU', 'Bittersweet', 'LEE HI'], ['TWS & 24kGoldn', 'YOU LIKE IT I LOVE IT', 'Youngjae (TWS)']];
  for (const [artist, title, name] of guests) assert.ok(on(artist, title).includes(name), `${name}: ${artist} | ${title}`);
  assert.deepEqual(on("Girls' Generation", 'Seoul').sort(), ['Jessica', 'Seohyun', 'Sunny', 'Taeyeon']);
  assert.ok(!on('DOWOON', 'Out of the Blue').includes('Heejin')); // Song Heejin
  assert.ok(!on('ILLIT', 'I Got Your Back').includes('Jisoo')); // of HANA
  assert.deepEqual([on('SMTOWN', 'The Cure').length, on('KARINA aespa', 'The Cure').length], [12, 0]); // the title names twelve singers
  assert.deepEqual([on('Park Hyo Shin', "It's You"), on('YUJU', 'Stay')], [['Park Hyo Shin'], ['Yuju']]); // stood on Hyoyeon and on Jinyoung
});

test('no song plays a dance practice or a choreography video', async () => {
  const videos = JSON.parse(await readFile(new URL('../data/videos.json', import.meta.url), 'utf8'));
  const drill = /choreograph|안무|dance practice/i;
  assert.deepEqual(Object.entries(videos).filter(([, v]) => drill.test(v.title)).map(([k]) => k), []);
});

test('a song of an outside artist is on the wheel of the idol it names', async () => {
  const videos = JSON.parse(await readFile(new URL('../data/videos.json', import.meta.url), 'utf8'));
  const plays = (name) => idolSongs(roster, byName.get(name)).map((s) => videos[s.key]?.id ?? videos[s.key]);
  assert.ok(plays('Yunjin').includes('cfA_ZNkvwsU'), 'MAX, STUPID IN LOVE');
  assert.ok(plays('Jungkook').includes('a7GITgqwDVg'), 'Charlie Puth, Left And Right');
  assert.ok(plays('PURPLE KISS').includes('WFqGKa6p1V8'), 'Sweet Juice');
  // one video is one card: no video stands under two song names on one wheel
  for (const idol of roster.idols) {
    const all = plays(idol.name).filter(Boolean);
    const twice = all.filter((id, i) => all.indexOf(id) !== i);
    assert.deepEqual(twice, [], idol.name);
  }
});
