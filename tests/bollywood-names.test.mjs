import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { actorsAmong, cleanNames, newVideos, olderVideos, otherFilm, parseCSV, plainFilm, readAliases, readConfirmed, readCredits, renamePhotos, tooEarly, withOld, wrongCard } from '../bollywood/scripts/names.mjs';
import { createSavedCards } from '../pop/src/saved-cards.js';
import { exportAll, importAll } from '../src/progress.js';
import { RENAMED } from '../src/validation.js';

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const data = JSON.parse(await readFile(file('bollywood/data/data.json'), 'utf8'));
const aliasRows = parseCSV(await readFile(file('bollywood/data/aliases.csv'), 'utf8'));
const creditRows = parseCSV(await readFile(file('bollywood/data/credits.csv'), 'utf8'));

test('a singer is a name: letters, no stray bracket, no remark', () => {
  for (const [text, names] of [
    ['Kavita Krishnamurthy, Vinod Rathod, }', ['Kavita Krishnamurthy', 'Vinod Rathod']],
    ['}', []], ['–', []], ['—', []], ['N, A', []], ['N/A', []], ['"Andhra King Taluka" Fans', []], ['Chorus', []], ['Instrumental', []],
    ['Mohit Chauhan, Tanvi Shah, SuVi, Shalini)', ['Mohit Chauhan', 'Tanvi Shah', 'SuVi', 'Shalini']],
    ['Haricharan, Mahalakshmi Iyer (Chorus, Humming)', ['Haricharan', 'Mahalakshmi Iyer']],
    ['Mahalakshmi Iyer (Chorus', ['Mahalakshmi Iyer']], ['Humming)', []],
    ['Suhas Sawan, Arun HK)', ['Suhas Sawan', 'Arun HK']],
    ['Nitin Mukesh feat. Jubin Nautiyal', ['Nitin Mukesh', 'Jubin Nautiyal']], ['Diljit Dosanjh ft Tarunam', ['Diljit Dosanjh', 'Tarunam']],
    ['Meet Bros, Rap by Earl Edgar', ['Meet Bros', 'Earl Edgar']], ['Arijit Singh, Crescendo Vocals by: Divya Kumar', ['Arijit Singh', 'Divya Kumar']],
    ['Pritam except where mentioned', ['Pritam']], ['Rahul Nambiar, Sricharan.', ['Rahul Nambiar', 'Sricharan']], ['Kumar Sanu, 5:26', ['Kumar Sanu']],
    // The raga, the crowd and what was said about a composer.
    ['Bhimpalasi', []], ['Malkauns', []], ['Raga Pahadi', []], ['Aslam Sabri, Party', ['Aslam Sabri']], ['Karthik, Diya, Group', ['Karthik', 'Diya']], ['Kavita Krishnamurthy, Children', ['Kavita Krishnamurthy']], ['Nathan, Woodwinds', ['Nathan']],
    ['Dilip Sen-Sameer Sen on T-Series', ['Dilip Sen-Sameer Sen']], ['G. V. Prakash Kumar, remixed, despite being featured in the film', ['G. V. Prakash Kumar']], ['Recreated by, Tushar Joshi', ['Tushar Joshi']],
    ['Krsna Solo, except where noted', ['Krsna Solo']], ['Tanishk Bagchi Original Track by Anand–Milind', ['Tanishk Bagchi', 'Anand–Milind']],
    // Names that look odd and are right.
    ['Kalyani Menon, Durga, Raga Boys, Kiran + Nivi', ['Kalyani Menon', 'Durga', 'Raga Boys', 'Kiran + Nivi']],
    ['Andrea Jeremiah, Withers, Bybit Rao', ['Andrea Jeremiah', 'Withers', 'Bybit Rao']], ['KK', ['KK']], ['Sam C. S., N. T. Rama Rao Jr.', ['Sam C. S.', 'N. T. Rama Rao Jr.']],
    ['Aditi "Dot" Saigal', ['Aditi "Dot" Saigal']], ["100RBH, 7Bantai'Z, W.i.S.H.", ['100RBH', "7Bantai'Z", 'W.i.S.H.']], ['Shankar–Ehsaan–Loy', ['Shankar–Ehsaan–Loy']],
    ['', []], [undefined, []],
  ]) assert.deepEqual(cleanNames(text), names, String(text));
});

test('a person has one name, and a bare first name only counts in the film it is said for', () => {
  const { star, singer } = readAliases([
    { kind: 'star', name: 'Ramya Krishnan', also: 'Ramya Krishna', film: '' }, { kind: 'star', name: 'Anushka Shetty', also: 'Anushka', film: 'Vettaikaaran' }, { kind: 'singer', name: 'KK', also: 'K. K.', film: '' }, { kind: 'singer', name: 'Kumar Sanu, Alka Yagnik', also: 'Kumar Sanu Alka Yagnik' },
  ]);
  assert.deepEqual([star('ramya krishna'), star('Anushka', 'Vettaikaaran'), star('Anushka', 'Sultan'), star('Rekha'), singer('K.K.'), singer('K.K'), singer('Kumar Sanu Alka Yagnik')], ['Ramya Krishnan', 'Anushka Shetty', 'Anushka', 'Rekha', 'KK', 'KK', 'Kumar Sanu, Alka Yagnik']);
  assert.throws(() => readAliases([{ kind: 'star', name: 'A', also: '' }]), /incomplete/);
  assert.throws(() => readAliases([{ kind: 'star', name: 'Bb', also: 'Aa' }, { kind: 'star', name: 'Cc', also: 'Aa' }]), /twice/);
  assert.throws(() => readAliases([{ kind: 'star', name: 'Bb', also: 'Aa' }, { kind: 'star', name: 'Cc', also: 'Bb' }]), /at once/);
  assert.deepEqual(renamePhotos({ 'Ramya Krishna': 1, Rekha: 2 }, { star }), { 'Ramya Krishnan': 1, Rekha: 2 });
  assert.deepEqual(renamePhotos({ 'Ramya Krishna': 1, 'Ramya Krishnan': 3 }, { star }), { 'Ramya Krishnan': 3 });
});

test('the data step cleans singers, joins two spellings of a star and says who made a song without a singer', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'bolly-names-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'data'));
  const songs = ['Alpha', 'Beta', 'Gamma', 'Delta'];
  await writeFile(join(root, 'data/aliases.csv'), 'kind,name,also,film\nstar,New Name,Old Name,\n');
  await writeFile(join(root, 'data/seeds.csv'), `deck,name,song,film,year,singers,composer,picturised_on
STARS,Old Name,Alpha,Film,2026,"One, }",Three,"Old Name, New Name"
STARS,New Name,Beta,Film,2026,},Three,New Name
STARS,New Name,Gamma,Film,2026,,,"New Name, Third Star"
STARS,New Name,Delta,Film,2026,Four,,New Name
STARS,Third Star,Alpha,Film,2026,"One, }",Three,Third Star
STARS,Third Star,Beta,Film,2026,},Three,Third Star
STARS,Third Star,Delta,Film,2026,Four,,Third Star
`);
  await writeFile(join(root, 'data/picks.csv'), `song,film,video,views,channel,uploaded,checked,title,backups\n${songs.map((s, i) => `${s},Film,videoid000${i},${900 - i},Label,,2026-12-26,${s},\n`).join('')}`);
  const step = async () => {
    await promisify(execFile)(process.execPath, [file('bollywood/scripts/resolve.mjs')], { env: { ...process.env, BOLLY_ROOT: root, BOLLY_OUT: root } });
    return JSON.parse(await readFile(join(root, 'data/data.json'), 'utf8'));
  };
  const built = await step();
  assert.deepEqual(built.songs.map((s) => [s.t, s.singers, s.by, s.stars]), [
    ['Alpha', ['One'], undefined, ['New Name', 'Third Star']], ['Beta', [], 'Three (music)', ['New Name', 'Third Star']],
    ['Gamma', [], 'New Name, Third Star (on screen)', ['New Name', 'Third Star']], ['Delta', ['Four'], undefined, ['New Name', 'Third Star']],
  ]);
  // Gamma has no row for Third Star, but names them.
  assert.deepEqual(built.artists.map((a) => [a.name, [...a.songs].sort()]), [['New Name', ['videoid0000', 'videoid0001', 'videoid0002', 'videoid0003']], ['Third Star', ['videoid0000', 'videoid0001', 'videoid0002', 'videoid0003']]]);
  // A song that is kept without a row in picks.csv takes a singer found later, and then says nothing else.
  await rm(join(root, 'data/picks.csv'));
  await writeFile(join(root, 'data/seeds.csv'), (await readFile(join(root, 'data/seeds.csv'), 'utf8')).replaceAll('2026,},', '2026,Five,'));
  assert.deepEqual((await step()).songs.filter((s) => s.t === 'Beta').map((s) => [s.id, s.singers, s.by]), [['videoid0001', ['Five'], undefined]]);
});

test('the film of a song is a film', () => {
  const byId = new Map(data.songs.map((s) => [s.id, s]));
  for (const s of data.songs) {
    assert.doesNotMatch(s.film, /^\s*#|^\W*$/, s.id);
    // The film Shaan has a song by Shaan; only Chakravarthy (1987) has the name of its composer.
    assert.ok(s.film === 'Chakravarthy' || !s.composer.split(', ').includes(s.film), `${s.id} ${s.t}: ${s.film} made the music`);
  }
  // Their titles name a hashtag, a singer, a director or a star where the film was looked for.
  for (const [id, film] of Object.entries({
    rFU28HBP7B0: 'Single', piNBxxgzEj8: 'Gurthunda Seethakalam', '4YY_-w_JpAA': 'Dear Krishna', GlOGXh7u0ow: 'Lal Haveli', JrC2PSY2G80: 'Yuva', gynzVSKgKgc: 'Yuva', r5jimPyHPII: 'Saawariya',
  })) assert.ok(byId.get(id)?.film.startsWith(film), `${id}: ${byId.get(id)?.film}`);
  for (const id of ['fPxRDrIt4Pk', '-rpPQnsP7zg', '79aHDxzkYL4', 'iBp-a212_Qw', 'O-FiIR7JEDY', 'dmlzpTYDC5k', 'yd0DrYimDHY']) assert.ok(!byId.has(id), `${id} is another song or has another star`);
});

test('a card plays the song it names, and an older card counts for it', async () => {
  const byId = new Map(data.songs.map((s) => [s.id, s])), renewed = await readFile(file('bollywood/new-videos.js'), 'utf8');
  // The video of a card in 1.2.0 was another song of the film, another film's song of that name, or somebody else's version of it.
  for (const [before, now, song, film] of [
    ['1jjDs69WWUQ', 'iCKp0SmF9T8', 'Mujhse Shaadi Karogi', 'Mujhse Shaadi Karogi'], ['8XtXLVylOoU', 'bKZTnnFU9HA', 'Kuch Kuch Hota Hai', 'Kuch Kuch Hota Hai'], ['kzTWRX9Dhrg', 'rkOakcMqJ-8', 'Chalte Chalte', 'Chalte Chalte'],
    ['lpQC8LCLhUw', 'QzWlpg23GEg', 'Pyar Do Pyar Lo', 'Janbaaz'], ['TvngY4unjn4', 'jTg15DrXhB0', 'Desi Kalakaar', 'Single'], ['Eyx0Hvi1_Ng', 'fz9IDb2FV-0', 'Padi Padi Leche', 'Padi Padi Leche Manasu'],
    ['ysoXp9IcSDs', '3CkNmS8X9qw', 'Chura Liya Hai Tumne Jo Dil Ko', 'Yaadon Ki Baaraat'], ['Xd29mNwjUQQ', '7lfFZs50JHM', 'Kinna Sona', 'Marjaavaan'], ['YnzN4DM0gAA', 'tlkWnGOm34k', 'Aila Re Aila', 'Khatta Meetha'],
    ['WkKWQ6aP9gw', '291X-45t83A', 'Oh Priya Priya', 'Ishq'],
    ['6436X3QNXLE', 'K_bqFi0JN5g', 'Suraj Hai Chanda Hai', 'Sivaji: The Boss'], ['qqRlgJ31VaU', 'iS_vWPIm0hw', 'Hamma Hamma', 'Bombay'], ['Ve2a1zWbf88', 'hJBHSmyqv0Y', 'Humraah', 'Malang'],
  ]) {
    assert.deepEqual([byId.get(now)?.t, byId.get(now)?.film], [song, film], now);
    assert.ok(!byId.has(before) && renewed.includes(`'${before}': '${now}'`), `${before} -> ${now}`);
  }
  for (const [id, song, film, year] of [
    ['ypSSrlyi5RQ', 'Ishq Di Galli Vich', 'No Entry', 2005], ['EsXG4YET4zs', 'Husnn Hai Suhaana', 'Coolie No. 1', 2020], ['svZPpCAxTQM', 'Husn Hai Suhana', 'Coolie No. 1', 1995], ['mhOkHwCH73g', 'Baarish', 'Single', 2020],
    // Swapped, another film of the name, or a title that was the name of the film.
    ['TTGQX0CXlL0', 'Mr. Perfect', 'Arya 2', 2009], ['NdqUv3hp3bY', 'Magadheera', 'Oke Okkadu', 1999], ['3DAjjzIuk-k', 'Saturday Night', 'Pandavulu Pandavulu Tummeda', 2014], ['4cffm7ZnkXs', 'Dulhe Raja', 'Hum Kisise Kum Nahin', 2002],
    ['1XwYoWDvDLA', 'Baadshah O Baadshah', 'Baadshah', 1999], ['w-Wd4vAbkio', 'Nuvvante Nakistamani', 'Santhosham', 2002], ['cJBCfSJkTXw', 'Masoom Chehra', 'Talaash: The Hunt Begins...', 2003], ['LROwbw1VA74', 'Chandni Roop Ki', 'Dus', 1997],
    ['PiqQAGTcrA0', 'Kasam Se Kasam Se', 'Jaanwar', 1999], ['hEViow4w1QE', 'Woh Kaun Thi', 'X: Past Is Present', 2015], ['IR9i8V86rtA', 'Tamasha', 'Single', 2020],
    ['qFhc3g8BZys', 'Mere Humsafar', 'Keemat', 1998], ['RFfwhrk0TFU', 'Chori Chori Chupke Chupke', 'Chori Chori Chupke Chupke', 2001], ['YLUGwmQK9Yk', 'Chand Aaya Hai', 'Dil Hi Dil Mein', 2000], ['zHHVPFPGHOA', 'Lo Sahib Phir Bhool Gayi Main', 'Maati Maangey Khoon', 1984],
    ['VObFR0ss0YI', 'Mannile', 'Mazhai', 2005], ['RFNmDyBKqk8', 'Manmarziyan', 'Lootera', 2013], ['dCXBfKs3UI8', 'Naa Jaane Kahan Se Aaya Hai', 'I, Me Aur Main', 2013], ['xycd6Kgk27c', 'Yeh Jism', 'Jism 2', 2012],
    ['wWftxC5Sqmg', 'Tune Yeh Kya Kiya', 'Bol Radha Bol', 1992], ['4HYrrHIk6l8', 'Aunty Ji', 'Ek Main Aur Ekk Tu', 2012], ['oFeaItjEr1A', 'Satt Bande', 'Parahuna', 2018], ['H2zaqPVQqOI', 'Maine Pee Hai Janab', 'Raaj Mahal', 1982],
    // The year of the song, not of the day a label put it up again.
    ['jz2gjvsiubA', 'Meri Chunar Udd Udd Jaye', 'Single', 2000], ['bglReTvdR_g', 'Tu', 'Single', 1998], ['DRoPphw3IdM', 'Mujhe Tumse Mohabbat Hai', 'Qayamat: City Under Threat', 2003],
    ['iM3RsJArXy4', 'Hawa Mein Udati Jaaye', 'Single', 2002], ['tSd0rVcC3pk', 'Kya Baat Hai O Jaane Jaan', 'Single', 2000],
    // A song of a film was filed as a single.
    ['G8PU1HjZZj4', 'Lehnga', 'Jatt & Juliet 3', 2024], ['MtZkXrbEApk', 'Rang Deeni', 'Dev', 2004], ['mZfucROLgWY', 'Akhiyan', 'Mirza: The Untold Story', 2012], ['EpsGLGHdwXs', 'Gaana Mere Bas Ki Baat Nahin', 'Astitva', 2000],
    // The label names this film, the card had another.
    ['2nK6WBcGPOw', 'Main Nikla Gaddi Leke', 'Gadar 2', 2023], ['VJ5VASvpIUY', 'Chakle Chakle', 'Deewane Huye Paagal', 2005], ['oxO22SdjRDc', 'Kabhi Hanste Hai Kabhi Rote Hai', 'Dushmani: A Violent Love Story', 1996],
  ]) assert.deepEqual([byId.get(id)?.t, byId.get(id)?.film, byId.get(id)?.year], [song, film, year], id);
});

test('a song that was filmed once and sung in two languages is one card, and so is a song with two videos', () => {
  const backups = new Map(data.songs.map((s) => [s.id, s.backups ?? []])), today = olderVideos(data.songs);
  for (const [second, card] of [['tGXnuFu2LHU', '4w4FHupEIo8'], ['vlkNcHDFnGA', 'k-atPa3QUis'], ['jtdnl7bGJhE', 'HfMTwkVQohM'], ['mf60ZIcQk0k', 'BcA53r7e_UI'], ['6UoUE99XAto', '9LHVKp-PgfI'], ['fP62gsrEr7E', 'rhnWwvtGLyQ'], ['bV2GklFBaT8', 'i2ceSzs2y4Q'], ['hWJxJhsVWio', 'yLI2k4Ffc8M'],
    ['Q-AV9KMLTFc', 'bESWkKFsKZE'], ['ufiWBv9h8dU', 'F-JoqgpSsBc'], ['ZLV6HA-MHKQ', 'fBRp9iIr6K8'], ['qQh_y1vT7jU', 'jnE4lfmLWGU'], ['kNw2G4dE6zk', 'KH4BlIvszws'], ['MgkGPK0Hf64', 'rLih_SVcVcg'], ['xlCRXHsxVVk', 'cqKr__ddilI'], ['p5AYTpfs0NA', 'ndTpO10kmgk'], ['d5KQ3pERQGA', 'xycd6Kgk27c'], ['Wwbd6Ay8g_w', '4HYrrHIk6l8'], ['goPexGc-SoI', 'RFNmDyBKqk8'], ['ATG6qBdzKlY', 'P4x2C6z80bQ'], ['dvZjQLAjdFM', 'K_bqFi0JN5g']]) {
    assert.ok(!backups.has(second) && backups.get(card)?.includes(second), `${second} is a backup of ${card}`);
    assert.equal(today.get(second), card, `the card of ${second} counts for ${card}`);
  }
});

test('a card shows the plain name of the film', () => {
  for (const [name, plain] of [['Agent Vinod (1977 film)', 'Agent Vinod'], ['Kasam (2001)', 'Kasam'], ['Dus (soundtrack)', 'Dus'], ['Lion (2015 Indian film)', 'Lion'], ['Single (Neeru Bajwa)', 'Single'], ['Single', 'Single'],
    ['Raaz: The Mystery Continues', 'Raaz: The Mystery Continues'], ['1942: A Love Story', '1942: A Love Story'], ['Love (Her)', 'Love (Her)']]) assert.equal(plainFilm(name), plain);
  for (const s of data.songs) assert.equal(plainFilm(s.film), s.film, s.id);
});

test('a card that cannot be right is known: its title, its recording, its film and its year', async () => {
  // Each of these was in the game.
  for (const card of [
    { song: 'Tu Mujhe Suna WithLyrics', film: 'Chandni' }, { song: 'Teasers', film: 'The Villain' }, { song: 'Singers', film: 'Dil Dhadakne Do' }, { song: 'Urmila Matondkar', film: 'Pyaar Tune Kya Kiya', stars: ['Urmila Matondkar'] },
    { song: 'Chura Liya Hai Tumne Jo Dil Ko', film: 'Yaadon Ki Baaraat', title: 'Chura Liya Hai Tumne Jo Dil Ko | Kunal Bojewar | Yaadon Ki Baaraat | Recreation' }, { song: 'Pehli Baar Mile Hain', film: 'Saajan', title: 'Pehli Baar Mile Hai - Recreated | Rahul Jain | Saajan' },
    { song: 'Humraah', film: 'Malang', title: 'Malang | Humraah (Behind the Scene) | Aditya, Disha' }, { song: 'Right Here Right Now', film: 'Bluffmaster!', title: 'Right Here Right Now | Acapella Version | Nikhita Gandhi' },
    { song: 'Priyathama Priyathama', film: 'Majili', title: 'Priyathama Priyathama Concept Song By Santhosh Goud' },
  ]) assert.notEqual(wrongCard(card), '', card.song);
  for (const card of [
    { song: 'Lets Dance', film: 'Ee Bandhana', title: 'Lets Dance Video Song | Ee Bandhana' }, { song: 'Yaara Seeli Seeli', film: 'Lekin...', title: 'A Tribute to #Lata Ji | Yaara Seeli Seeli | Lekin (1991)' }, { song: 'Tribute', film: 'Sumo', title: 'Sumo – Tribute Song | Mirchi Shiva' },
    { song: 'Ek Ladki Bheegi Bhaagi Si', film: 'Single', title: 'Ek Ladki Bheegi Bhaagi Si | Urvashi Rautela |Recreation|Official Video' }, { song: 'Discover', film: 'Undercover', title: 'Discover | Undercover' }, { song: 'Shaan Se', film: 'Shaan', stars: ['Shaan'] },
  ]) assert.equal(wrongCard(card), '', card.song);

  const { film } = readAliases(aliasRows), from = otherFilm([...new Set(data.songs.map((s) => s.film)), 'Bhaag Johnny', 'Thank You', 'Uyire Uyire', 'Nani', 'Fool N Final'], film);
  assert.equal(from({ song: 'Kinna Sona', film: 'Marjaavaan', title: 'Kinna Sona FULL VIDEO Song - Bhaag Johnny | Kunal Khemu' }), 'Bhaag Johnny');
  assert.equal(from({ song: 'Pyar Do Pyar Lo', film: 'Janbaaz', title: '"Thank you" "Pyaar Do Pyar Lo" Video Song | Feat. Akshay Kumar' }), 'Thank you');
  assert.equal(from({ song: 'Oh Priya Priya', film: 'Ishq', title: 'Oh Priya Priya - Uyire Uyire |  Video Song | Anup Rubens' }), 'Uyire Uyire');
  for (const card of [
    { song: 'Hoyna Hoyna', film: "Nani's Gang Leader", title: 'Hoyna Hoyna | Gangleader | Nani' }, { song: 'Thank You', film: 'Janbaaz', title: 'Thank You | Rekha' }, { song: 'Kinna Sona', film: 'Single', title: 'Kinna Sona - Bhaag Johnny' },
    { song: 'Yeh Dooriyan', film: 'Fool & Final', title: 'Yeh Dooriyan | Fool N Final | Shahid Kapoor' },
    { song: 'Kinna Sona', film: 'Marjaavaan', title: 'Kinna Sona | Marjaavan | Bhaag Johnny' }, { song: 'Mera Chand Mujhe Aaya Hai Nazar', film: 'Yeh Hai Mumbai Meri Jaan', year: 1999, title: 'Mera Chand Mujhe Aaya Hai Nazar | Saif Ali Khan | Mr. Aashiq' },
  ]) assert.equal(from(card), '', card.title);

  const cards = (...years) => years.map((year, i) => ({ id: `v${i}`, year, stars: ['Star'] }));
  assert.deepEqual(tooEarly(cards(2019, 1957, 2021)), [['v1', 'Star']]);
  assert.deepEqual([tooEarly(cards(1975, 1990, 1991)), tooEarly(cards(1957, 1958, 2020)), tooEarly(cards(1957, 2020))], [[], [], []], '15 years, two films of the time, and too few cards to tell');

  // All cards there are. The data step says the same before it writes anything.
  const titles = new Map(parseCSV(await readFile(file('bollywood/data/picks.csv'), 'utf8')).map((p) => [p.video, p.title])), wheel = new Set(data.artists.map((a) => a.name));
  // Only a card in confirmed.csv may look wrong, and none is there without need.
  const confirmed = readConfirmed(parseCSV(await readFile(file('bollywood/data/confirmed.csv'), 'utf8'))), looksWrong = new Set(tooEarly(data.songs).filter(([, star]) => wheel.has(star)).map(([id]) => id));
  for (const s of data.songs) {
    const card = { song: s.t, film: s.film, year: s.year, stars: s.stars, singers: s.singers, title: titles.get(s.id) ?? '' };
    const why = wrongCard(card) || from(card);
    if (why) looksWrong.add(s.id);
    if (!confirmed.has(s.id)) assert.equal(why, '', `${s.id} ${s.t} | ${s.film}`);
  }
  assert.deepEqual([...looksWrong].sort(), [...confirmed].sort());
});

test('the data step refuses the cards that cannot be right, all at once, and writes nothing', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'bolly-wrong-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'data'));
  const write = async (songs) => {
    await writeFile(join(root, 'data/seeds.csv'), `deck,name,song,film,year,singers,composer,picturised_on\n${songs.map(([song, film, year]) => `STARS,A Star,${song},${film},${year},One Singer,,A Star\n`).join('')}`);
    await writeFile(join(root, 'data/picks.csv'), `song,film,video,views,channel,uploaded,checked,title,backups\n${songs.map(([song, film, , title], i) => `${song},${film},videoid000${i},${900 - i},Label,,2026-12-26,${title},\n`).join('')}`);
  };
  const step = () => promisify(execFile)(process.execPath, [file('bollywood/scripts/resolve.mjs')], { env: { ...process.env, BOLLY_ROOT: root, BOLLY_OUT: root } });
  const good = [['Alpha', 'First Film (2020 film)', 2020, 'Alpha | First Film'], ['Beta', 'Second Film', 2021, 'Beta | Second Film'], ['Gamma', 'Single (A Star)', 2022, 'Gamma | A Star']];
  await write([...good, ['Delta WithLyrics', 'First Film', 2020, 'Delta | First Film'], ['Epsilon', 'First Film', 2020, 'Epsilon | Second Film'], ['Zeta', 'Second Film', 2021, 'Zeta Recreated | Second Film'], ['Eta', 'Old Film', 1957, 'Eta | Old Film']]);
  await assert.rejects(step(), (e) => {
    for (const why of [/videoid0003 .*not of a song/, /videoid0004 .*from Second Film/, /videoid0005 .*another recording: Recreated/, /videoid0006 .*A Star has no other film/]) assert.match(e.stderr, why);
    assert.doesNotMatch(e.stderr, /videoid000[012]/);
    return true;
  });
  await assert.rejects(readFile(join(root, 'data/data.json')), /ENOENT/);
  await write(good);
  await step();
  const films = async () => JSON.parse(await readFile(join(root, 'data/data.json'), 'utf8')).songs.map((s) => [s.id, s.film]);
  assert.deepEqual(await films(), [['videoid0000', 'First Film'], ['videoid0001', 'Second Film'], ['videoid0002', 'Single']]);
  // A card that looks wrong and is right by a source is no reason to stop; the others still are.
  await write([...good, ['Dekho Trailer', 'First Film', 2020, 'Dekho Trailer | First Film'], ['Eta', 'Old Film', 1957, 'Eta | Old Film']]);
  const confirm = (...ids) => writeFile(join(root, 'data/confirmed.csv'), `video,song,film,looks,source\n${ids.map((id) => `${id},A,B,odd,title of the video\n`).join('')}`);
  await confirm('videoid0003');
  await assert.rejects(step(), (e) => /videoid0004 .*A Star has no other film/.test(e.stderr) && !/videoid0003/.test(e.stderr));
  await confirm('videoid0003', 'videoid0004');
  await step();
  assert.equal((await films()).length, 5);
  assert.throws(() => readConfirmed([{ video: 'videoid0003', looks: 'odd', source: '' }]), /incomplete/);
  assert.throws(() => readConfirmed([1, 2].map(() => ({ video: 'videoid0003', looks: 'odd', source: 's' }))), /twice/);
  await rm(join(root, 'data/confirmed.csv'));
  await write(good);
  // Kept without a row in picks.csv, too: the plain name on the card is the name in the list.
  await rm(join(root, 'data/picks.csv'));
  await step();
  assert.deepEqual(await films(), [['videoid0000', 'First Film'], ['videoid0001', 'Second Film'], ['videoid0002', 'Single']]);
});

test('every singer and star in the data is a name, and nobody is there under two', () => {
  const { star, singer } = readAliases(aliasRows);
  for (const song of data.songs) {
    assert.deepEqual(cleanNames(song.singers.join(', ')), song.singers, song.id);
    assert.deepEqual(song.singers.map((name) => singer(name)), song.singers, song.id);
    assert.deepEqual(song.stars.map((name) => star(name, song.film)), song.stars, song.id);
    assert.ok(song.singers.length || song.by, `${song.id} says whose it is`);
  }
  const known = new Set(data.artists.map((a) => a.name));
  for (const { kind, also, film } of aliasRows) assert.ok(kind !== 'star' || film || !known.has(also), `${also} is on the wheel`);
});

test('the singer is who sings, not who is on screen', () => {
  const sings = readCredits([
    { video: 'videoid0000', singers: 'K. K., Shaan', source: 'description of videoid0000' }, { video: 'videoid0001', singers: '', source: 'no source names the singer' },
  ], (name) => (name === 'K. K.' ? 'KK' : name), ['Salman Khan']);
  assert.deepEqual(sings('videoid0000', ['Salman Khan']), ['KK', 'Shaan'], 'a source wins over the list');
  assert.deepEqual(sings('videoid0001', ['Bob']), []);
  assert.deepEqual(sings('videoid0002', ['Salman  khan', 'Shaan']), ['Shaan'], 'on screen and in no source');
  assert.deepEqual(sings('videoid0002', ['Bobby Deol', 'Shaan'], ['Bobby Deol']), ['Shaan'], 'on screen in this song only');
  assert.throws(() => readCredits([{ video: 'videoid0000', singers: 'Shaan', source: '' }]), /incomplete/);
  assert.throws(() => readCredits([{ video: 'videoid0000', singers: 'A b', source: 's' }, { video: 'videoid0000', singers: 'A b', source: 's' }]), /twice/);
  // The descriptions of the labels name these singers; the list had the actor.
  const byId = new Map(data.songs.map((s) => [s.id, s]));
  for (const [id, singers] of Object.entries({
    'B5r_Z6sot1c': ['Shaan', 'Shreya Ghoshal'], 'hguCl0Z8-0Q': ['Alka Yagnik', 'Kumar Sanu'], 'dT-8bORRsrU': ['Jaishree Shivram'], ramWhUINlfQ: ['Sonu Nigam', 'Alka Yagnik'], '5iaBnk7GV4o': ['Kumar Sanu', 'Devki Pandit'],
    qdWrh00pLqw: ['Abhijeet Bhattacharya', 'Udit Narayan', 'Kavita Krishnamurthy', 'Sapna Mukherjee'], '0DOOnuChLF0': ['Abhijeet Bhattacharya', 'Poornima'], Gsl8Y11HsVo: ['Vinod Rathod', 'Udit Narayan', 'Sadhana Sargam'],
    LyT0TDK70zA: ['Alka Yagnik'], xwtd3pXuuGw: ['Udit Narayan', 'Bela'], CSzh_6Kjjxc: ['Mohammed Aziz'], AVEfqGEILTA: ['Kishore Kumar', 'Asha Bhosle', 'Bappi Lahiri', 'Amit Kumar', 'Vijay Vandict'],
    // The title of these three names the composer, the director and the film.
    '3ZM61CrN42E': ['Akhil'], '2BZz-mLNw6E': ['P. Susheela', 'S. P. Balasubrahmanyam'], BcA53r7e_UI: ['Sooraj Santhosh', 'Pranavi'],
    // The list had the singers of another song of the film, or people nobody names there.
    KqZag2RnUEg: ['Alka Yagnik'], nbW31R2ReqQ: ['Alka Yagnik', 'Udit Narayan'], RFNmDyBKqk8: ['Shilpa Rao', 'Amitabh Bhattacharya', 'Amit Trivedi'], M43y1Hodn2c: ['Lata Mangeshkar', 'Mohammed Rafi'], xxDC0XXL1o0: ['Mohammed Rafi'],
    wK9yImO5mPw: ['Sameera Bharadwaj'], EX8wARHSvp4: ['Alka Yagnik', 'Mohammed Aziz'], GA3E7t5RLTE: ['Shaan', 'Shreya Ghoshal', 'Jayesh Gandhi'], Op7Vi84KL6Q: ['Alka Yagnik', 'Sonu Nigam'], oFeaItjEr1A: ['Rajvir Jawanda'],
    // These two do sing.
    Zp6eB612Scs: ['Shraddha Kapoor'], QPGmwRNkffc: ['Ranveer Singh'],
  })) assert.deepEqual(byId.get(id).singers, singers, `${id} ${byId.get(id).t}`);
  // Whoever is on screen in this game and sings has a source that says so.
  const credits = new Map(creditRows.map((r) => [r.video, r])), acts = new Set(data.artists.map((a) => a.name));
  for (const s of data.songs) if (s.singers.some((name) => acts.has(name) || s.stars.includes(name))) assert.ok(credits.has(s.id), `${s.id} ${s.t}: ${s.singers}`);
  for (const { video, song } of creditRows) assert.ok(byId.has(video), `credits.csv: ${song} is not in the game`);
});

test('an actor in the title of a video is not taken for its singer', () => {
  const song = (stars, singers) => ({ stars, singers });
  const actor = actorsAmong([song(['Rajkumar', 'Rekha'], ['Rajkumar', 'Mohammed Rafi']), song(['Rajkumar'], ['Asha Bhosle']), song(['Rajkumar'], ['Mohammed Rafi']),
    song(['Diljit Dosanjh'], ['Diljit Dosanjh']), song(['Diljit Dosanjh'], ['Diljit Dosanjh']), song(['Diljit Dosanjh'], ['Shaan']), song(['Shaan'], ['Shaan'])]);
  assert.ok(actor('Rajkumar') && actor('RAJKUMAR'));
  assert.ok(!actor('Diljit Dosanjh'), 'he sings most of his songs');
  assert.ok(!actor('Shaan') && !actor('Mohammed Rafi') && !actor('Rekha'), 'seldom or never on screen');
  // In the game every such singer has a source.
  const credits = new Set(creditRows.map((r) => r.video)), among = actorsAmong(data.songs);
  for (const s of data.songs) if (s.singers.some(among)) assert.ok(credits.has(s.id), `${s.id} ${s.t}: ${s.singers}`);
});

test('the card of a star who has a new name stays: in the browser and in a backup', () => {
  const known = new Set(data.artists.map((a) => a.name)), key = 'bolly.collection.v1';
  for (const [before, today] of Object.entries(RENAMED)) assert.ok(known.has(today) && !known.has(before), today);
  const store = new Map([[key, '{"a":["Raashi Khanna","Rekha"],"s":["videoid0000"]}']]);
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const old = exportAll({ storage });
  globalThis.localStorage = storage;
  const saved = createSavedCards(key);
  assert.deepEqual(saved.cards(), { a: ['Raashii Khanna', 'Rekha'], s: ['videoid0000'] });
  assert.equal(saved.add('artist', 'Raashii Khanna'), false, 'she is not won a second time');
  saved.add('song', 'videoid0001');
  assert.deepEqual(JSON.parse(store.get(key)), { a: ['Raashii Khanna', 'Rekha'], s: ['videoid0000', 'videoid0001'] });
  // A backup from before joins with the cards of today, and she counts once.
  const backup = old.replace('Raashii', 'Raashi');
  assert.deepEqual(importAll(backup, { storage }), { ok: true, added: 0 });
  assert.deepEqual(JSON.parse(store.get(key)).a, ['Raashii Khanna', 'Rekha']);
});

test('a song is there once, and the card of the video that went is the card of the one that stays', async () => {
  const { film } = readAliases(aliasRows), byId = new Map(data.songs.map((s) => [s.id, s])), seen = new Map();
  const same = (text) => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/(.)\1+/g, '$1');
  for (const s of data.songs) {
    assert.equal(film(s.film, String(s.year)), s.film, `${s.id}: another spelling of the film`);
    const at = `${same(s.t)}|${same(s.film)}|${s.year}`;
    assert.ok(!seen.has(at) || seen.get(at).singers.join() !== s.singers.join(), `${s.id} and ${seen.get(at)?.id}: ${s.t}`);
    seen.set(at, s);
  }
  for (const [gone, stays] of [['Zti5s48tc7k', 'iMmKHLFZn10'], ['bSjVgMphIys', 'CB1XRxtn1TU'], ['K7o5Q2gBNF8', 'CqbKevWZQqE'], ['Sj7uK0vy6xI', 'auIDhujdAc4'], ['2m5p6ricIbQ', 'ASdyYQCT1fs'], ['1OHxdH2b5d8', 'tWetokWmX4g'], ['fPxRDrIt4Pk', 'r5jimPyHPII'], ['nP6FSZM8A30', 'r5jimPyHPII']])
    assert.ok(!byId.has(gone) && byId.get(stays).backups.includes(gone), `${gone} -> ${stays}`);
  assert.equal(await readFile(file('bollywood/new-videos.js'), 'utf8'), newVideos(data.songs), 'run node bollywood/scripts/resolve.mjs');
  const two = [{ id: 'a', backups: ['b', 'c'] }, { id: 'd', backups: ['c', 'a', 'e', 'f'], was: ['x'] }];
  assert.deepEqual([...olderVideos(two)], [['b', 'a'], ['e', 'd'], ['f', 'd']], 'a video of two songs, and one that is a song itself, stand for nothing');
  assert.deepEqual(withOld(two, new Set(['a', 'c', 'e'])).map((s) => s.was), [undefined, ['e']], 'only what a release had is somebody\'s card');
  const { bollywood } = JSON.parse(await readFile(file('tests/fixtures/release-1.2.0.json'), 'utf8'));
  assert.deepEqual(data.songs.map((s) => s.was), withOld(data.songs, new Set(bollywood.songs.split(' '))).map((s) => s.was), 'run node bollywood/scripts/resolve.mjs');
  // Both videos of Yaar Naa Miley were cards in 1.2.0.
  const key = 'bolly.collection.v1', store = new Map([[key, '{"a":[],"s":["Zti5s48tc7k"]}']]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  await import('../bollywood/new-videos.js');
  const saved = createSavedCards(key);
  assert.deepEqual(saved.cards().s, ['Zti5s48tc7k', 'iMmKHLFZn10']);
  assert.equal(saved.add('song', 'iMmKHLFZn10'), false, 'it is not won a second time');
});

test('a singer has one spelling', () => {
  const { singer } = readAliases(aliasRows), letters = new Map();
  // Aditya N and Adityan are two people; whether Sri Charan and Sricharan are is not known.
  const two = new Set(['Adityan', 'Sricharan']);
  for (const name of new Set(data.songs.flatMap((s) => [...s.singers, ...s.composer.split(', ')]).filter(Boolean))) {
    assert.equal(singer(name), name, 'another spelling in data/aliases.csv');
    const plain = name.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
    assert.ok(!letters.has(plain) || two.has(name) || two.has(letters.get(plain)), `${name} and ${letters.get(plain)}`);
    letters.set(plain, name);
  }
  for (const [one, name] of [['Amaal Malik', 'Amaal Mallik'], ['Sadhna Sargam', 'Sadhana Sargam'], ['K.S. Chitra', 'K. S. Chithra'], ['S.P. Balu', 'S. P. Balasubrahmanyam'], ['Rahul Dev Burman', 'R. D. Burman'], ['Mohd. Aziz', 'Mohammed Aziz'],
    ['Kamal Khan', 'Kamal Khan'], ['Kamaal Khan', 'Kamaal Khan']]) assert.equal(singer(one), name);
});

test('songs that a remark about dubs and versions had kept out are on the wheels', () => {
  const byId = new Map(data.songs.map((s) => [s.id, s]));
  for (const [id, song, star, by] of [
    ['KlT1ifkTsG8', 'Chillu Ranthal', 'Sai Pallavi', 'Job Kurian'], ['Jx310JG_lK4', 'Raabta', 'Adah Sharma', 'Jubin Nautiyal'], ['52oV73hkKBA', 'Kanhaiya Re', 'Bhagyashree', 'Alka Yagnik'],
    ['7zUePw6qOQM', 'Mann Kailash', 'Bhagyashree', 'Alka Yagnik'], ['Oi20VJxjcFc', 'Diya Jalao Ram Naam Ka', 'Bhagyashree', 'Alka Yagnik'], ['9mWdw-09dso', 'Dheeme Dheeme', 'Neha Sharma', 'Tony Kakkar'],
  ]) {
    const s = byId.get(id);
    assert.deepEqual([s?.t, s?.singers], [song, [by]], id);
    assert.ok(s.stars.includes(star) && data.artists.some((a) => a.name === star && a.songs.includes(id)), `${id}: ${star}`);
  }
});

test('the songs everybody knows are on the wheel of who is in the video', () => {
  const byId = new Map(data.songs.map((s) => [s.id, s]));
  for (const [id, song, star] of [
    ['Q7F6ZlEoIUI', 'Haanikaarak Bapu', 'Zaira Wasim'], ['kuhKHiJx8NM', 'Gilehriyaan', 'Sanya Malhotra'], ['HfMTwkVQohM', 'Jimikki Ponnu', 'Rashmika Mandanna'],
    ['k73w-k9_e7g', 'Thenmozhi', 'Nithya Menen'], ['aP7qPDeoIv0', 'Simtaangaran', 'Keerthy Suresh'], ['i1BqRYMFS08', 'Appadi Podu', 'Trisha Krishnan'],
    ['ggJMQHltiQc', 'Diamond', 'Roopi Gill'], ['NwdQx2P_ytk', 'Bijlee Bijlee', 'Palak Tiwari'],
    ['u6bk53x2Kno', 'Koi Ladki Hai', 'Karisma Kapoor'], ['yjYE41bYnUM', 'In Aankhon Ki Masti', 'Rekha'], ['g8waHAV2lwM', 'Maar Dala', 'Madhuri Dixit'],
    ['-Px0efU00uQ', 'O Mere Dil Ke Chain', 'Tanuja'], ['R54SD2EHtVc', 'Jai Jai Shiv Shankar', 'Mumtaz'], ['PQrLPtHtP_Y', 'Rishta Dilon Ka Tode Na Toote', 'Shilpa Shetty'],
  ]) {
    assert.equal(byId.get(id)?.t, song, id);
    assert.ok(data.artists.some((a) => a.name === star && a.songs.includes(id)), `${song}: ${star}`);
  }
});

test('a star of the film who is not in the video has no card of it', () => {
  const byId = new Map(data.songs.map((s) => [s.id, s]));
  // The label names one actress in the title of the video; the list had every actress of the film, or of another film of that name.
  for (const [id, there, gone] of [
    ['2_BOt-1_yiM', 'Kareena Kapoor Khan', 'Zeenat Aman'], ['eH_oARs8j9Q', 'Priyanka Chopra', 'Zeenat Aman'], ['UCsW7nea7sI', 'Shilpa Shetty', 'Kajol'], ['OsBqRHx2JAA', 'Kajol', 'Shilpa Shetty'], ['sd84Wqq6UzM', 'Parineeti Chopra', 'Jacqueline Fernandez'],
    ['7jhSVtC6Axs', 'Rimi Sen', 'Bipasha Basu'], ['2E2WA8_teMY', 'Udita Goswami', 'Shamita Shetty'], ['L46LdR9j7qA', 'Payal Rajput', 'Kajal Aggarwal'], ['wLtFFR6DQFg', 'Karisma Kapoor', 'Sushmita Sen'], ['h36kZpJGiUA', 'Esha Deol', 'Hansika Motwani'],
    // She sings there.
    ['8T7WQrcyE9s', 'Hansika Motwani', 'Shruti Haasan'], ['Hi0zzTVkGhE', 'Rakul Preet Singh', 'Shirley Setia'],
  ]) {
    const on = data.artists.filter((a) => a.songs.includes(id)).map((a) => a.name);
    assert.ok(on.includes(there) && !on.includes(gone) && !byId.get(id).stars.includes(gone), `${id}: ${on}`);
  }
  // No star of this game is in these, or the video is two songs at once.
  for (const id of ['XE5pvFV6zgM', 'OAHn2d5BOR0', 'pUL_SMnp9p4', 'ztpPlMekz0w', 'Tggg23a5mJI', 'OANnnheEoNo']) assert.ok(!byId.has(id), id);
});

test('the page finds every file it asks for, on this computer and online', async () => {
  const online = JSON.parse(await readFile(file('site-files.json'), 'utf8')), server = await readFile(file('scripts/serve.mjs'), 'utf8');
  const asked = [...(await readFile(file('bollywood/entry.js'), 'utf8')).matchAll(/^import (?:.* from )?'\.\/(.+?)'/gm)].map((m) => `bollywood/${m[1]}`);
  assert.ok(asked.includes('bollywood/new-videos.js'));
  for (const name of asked) assert.ok(online.includes(name), name);
  assert.match(server, /read\('site-files\.json'\)/, 'the local server publishes the same list');
});
