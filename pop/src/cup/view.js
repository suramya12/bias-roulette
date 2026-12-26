// The cup on screen: one match at a time, the dial for "Can't choose", and the way to the result.
// The rules are in rules.js, the sizes in layout.js. A choice counts and is saved the moment it is made; what follows is
// only motion, so a reload or another mode in the middle of it loses nothing.
//
// One of three screens is there: an opening (a friend's cup, a link that does not work), the match, or the result. On all
// of them the hub is the one thing to press. What is needed now and then is in the sheet behind the name of the round.
import { reduced } from '../cards.js';
import { showToast } from '../../../src/toast.js';
import { choose, createCup, isDone, match, roundName, undo } from './rules.js';
import { decodeCup, encodeCup } from './link.js';
import { createStore, keyOf } from './store.js';
import { createWheel } from './wheel.js';
import { createRail } from './bracket.js';
import { createResult } from './result.js';
import { createSheet, placeOf } from './sheet.js';
import { headOf, matchLayout, videoLayout } from './layout.js';
import { button, createDeck, creditOf, el, fill, linesIn, preload, spoken, titleIn, writeLines } from './parts.js';
import { fitName } from '../type.js';

const LEAVE = 150, ENTER = 200;     // ms: the one that is out goes, the next two come. Together under 400
const SAID = 1000;                  // ms: how long the answer of the dial stands
const GUARD = 200;                  // a second tap meant for the last pair must not choose from the new one
const CHEVRON = '<svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="m1 1.5 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

export function createView(section, context) {
  const { config, sound, win, createPlayer } = context, desk = context.desk(section);
  const deck = createDeck(context), store = createStore(config.storage + '.cup');
  const away = () => !!section.closest('[hidden]');
  const still = () => reduced.matches || document.hidden || away();
  const hear = (name, ...args) => { if (!away()) sound[name](...args); };

  // ---------- the page ----------
  const live = el('p', 'sr-only');
  live.setAttribute('role', 'status');
  const round = el('span'), more = button('cup-round', '', openSheet);
  more.append(round);
  more.insertAdjacentHTML('beforeend', CHEVRON);
  more.setAttribute('aria-haspopup', 'dialog');
  const count = el('span', 'cup-count'), corner = el('span', 'cup-corner'), heading = el('h2', '', more);
  const undoButton = button('text-btn cup-undo', 'Undo', takeBack), lastButton = button('text-btn cup-last', 'Last cup', goBack);
  const rail = createRail(), sides = [0, 1].map(createSide);
  const video = el('div', 'cup-video'), pair = el('div', 'cup-pair', sides[0].node, sides[1].node);
  video.hidden = true;
  const stage = el('div', 'cup-stage', el('div', 'cup-head', heading, count, corner), rail.node, video, pair);
  const opening = el('div', 'cup-opening');
  const wheel = createWheel(desk, { onPress: () => cannotChoose() });
  const sheet = createSheet({ deck, onStart: start, onBack: goBack });
  const again = () => { const { kind, cup } = game(); start(kind, cup.entrants.length); };
  const result = createResult({ section, context, deck, onUndo: takeBack, onPlay: play, onSheet: openSheet, onBack: goBack, onWatch: (on) => desk.hub('New cup', again, { dark: on }) });
  section.replaceChildren(live, opening, stage, result.node, sheet.node);
  section.classList.add('cup');

  desk.on.tick = (index) => wheel.tick(index);
  desk.on.flick = (speed) => { if (screen !== 'match' || desk.state.off || busy) return false; cannotChoose(speed); return true; };
  desk.on.place = () => { wheel.place(); if (screen === 'match') lay(); else if (screen === 'over') result.lay(); else if (screen === 'opening') layOpening(); };

  let screen = null;      // 'opening' | 'match' | 'over'
  let entrants = [];      // by slot
  let peek = false;       // looking at a friend's result without having played
  let busy = null;        // the timer that ends the answer on screen
  let openAt = 0;
  let player = null, inside = -1; // inside: the side whose video is in the player
  const game = () => store.current();
  const load = () => { entrants = game().cup.entrants.map((code) => deck.entrant(game().kind, code)); };
  const now = () => match(game().cup);

  /** One side of the match. The elements stay for the whole cup, so the keyboard stays where it is. */
  function createSide(side) {
    // The picture is the large target for a hand. The title is the same button for the keyboard and a screen reader.
    const picture = button('cup-picture', '', () => pick(side)), box = el('span', 'cup-pic');
    picture.append(box);
    picture.tabIndex = -1;
    picture.setAttribute('aria-hidden', 'true');
    const title = el('strong'), by = el('small'), sleeve = button('cup-sleeve', '', () => pick(side));
    sleeve.append(el('span', 'cup-verb', 'Choose '), title, ' ', by);
    sleeve.addEventListener('keydown', (event) => {
      if (event.repeat && event.key !== 'Tab') event.preventDefault(); // a held Enter is one choice
      const other = { ArrowLeft: 0, ArrowUp: 0, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (other === undefined) return;
      event.preventDefault();
      sides[other].sleeve.focus();
    });
    const play = button('text-btn cup-play', 'Play', () => (inside === side ? closeVideo() : watch(side)));
    const foot = el('div', 'cup-foot', sleeve, play);
    return { node: el('div', 'cup-side', picture, foot), picture, box, title, by, sleeve, play, foot };
  }

  // ---------- one match ----------
  const say = (text) => { live.textContent = text; };
  const place = ({ index, of }) => (of === 1 ? '' : `${index + 1} of ${of}`);
  const question = () => (game().kind === 'song' ? 'Which one stays?' : config.noun === 'title' ? 'Which one next?' : 'Whose video next?');

  /** Everything that depends on the window: from numbers alone, before the browser lays anything out. */
  function lay() {
    const area = desk.area, m = now();
    if (!area || !m) return;
    const who = m.pair.map((slot) => entrants[slot]), people = deck.people(game().kind), large = m.size <= 4;
    const small = area.side && !area.short ? 17 : 15, line = small === 17 ? 24 : 20;
    // Film and singers in a narrow letter where that saves a line: the line goes to the picture.
    const byIn = (one, w) => { const [wide, long] = ['400', '400 condensed'].map((font) => (one.by ? linesIn(one.by, w, `${font} ${small}px`) : 0)); return { long: long < wide, lines: Math.min(area.side ? 3 : 2, wide, long) }; };
    const measure = (w, top) => Math.max(...who.map((one) => { const { size, lines } = titleIn(one, w, top); return Math.ceil(lines.length * size * 1.06) + byIn(one, w).lines * line; }));
    const box = matchLayout(area, { people, large, credit: who.some((one) => one.photo) ? 48 : 0, measure }), film = videoLayout(area);
    for (const [name, value] of Object.entries({ pw: box.w, ph: box.h, lead: box.lead, gap: box.gap, by: small, line, headline: headOf(area, large).line, vw: film.w, vh: film.h, vlead: film.lead })) stage.style.setProperty(`--${name}`, `${Math.floor(value * 10) / 10}px`);
    stage.classList.toggle('rows', box.rows);
    stage.classList.toggle('beside', box.beside);
    stage.classList.toggle('large', large);
    sides.forEach(({ title, by, box: frame }, i) => {
      writeLines(title, titleIn(who[i], box.text, box.top));
      by.classList.toggle('long', byIn(who[i], box.text).long);
      if (frame.dataset.of !== `${who[i].code}${box.w}${box.h}${!!who[i].photo}`) fill(frame, who[i], box);
      frame.dataset.of = `${who[i].code}${box.w}${box.h}${!!who[i].photo}`;
    });
  }

  function show(next) {
    screen = next;
    opening.hidden = next !== 'opening';
    stage.hidden = next !== 'match';
    result.node.hidden = next !== 'over';
  }

  function dropPlayer() {
    player?.destroy();
    player = null;
    inside = -1;
    video.hidden = true;
    video.replaceChildren();
    stage.classList.remove('has-video');
    sides.forEach(({ node, play }, side) => { node.classList.remove('playing'); play.textContent = 'Play'; labelPlay(side); });
  }
  const labelPlay = (side) => { const m = entrants.length ? now() : null; if (m) sides[side].play.setAttribute('aria-label', `${inside === side ? 'Close' : 'Play'} ${spoken(entrants[m.pair[side]])}`); };

  /** What is on screen, to see whether a cup has changed since. */
  const stateOf = ({ kind, cup, friend }) => [keyOf({ kind, cup }), cup.picks.join(''), friend?.picks.join('')].join();
  let drawn = '';

  /** focus: the button that was pressed goes away with the screen it was on. */
  function render({ enter = false, focus = false } = {}) {
    const wasMatch = screen === 'match', held = !away() && section.contains(document.activeElement);
    const lost = () => document.activeElement === document.body || !!document.activeElement?.closest('[hidden]');
    const { kind, cup, by, friend } = game();
    drawn = stateOf(game());
    clearTimeout(busy);
    busy = null;
    dropPlayer();
    sides.forEach(({ node }) => { node.classList.remove('won', 'lost', 'lit'); node.getAnimations().forEach((motion) => motion.cancel()); });
    if (isDone(cup) || peek) {
      wheel.cancel();
      show('over');
      desk.hub('New cup', again);
      result.render({ kind, cup: peek ? friend : cup, by, friend: peek ? null : friend, entrants, peek, waiting: store.waiting() });
      wheel.engrave(result.four().map((who) => who.name), { at: 0 });
      if (focus || (held && lost())) result.focus();
      return;
    }
    result.clear();
    show('match');
    const m = match(cup), gone = m.pair.map((slot) => entrants[slot].gone);
    round.textContent = roundName(m.size);
    count.replaceChildren(...(place(m) ? [el('span', 'sr-only', 'Match '), place(m)] : []));
    rail.render(cup);
    turnCorner();
    sides.forEach(({ node, picture, sleeve, by: line, play, foot }, side) => {
      const who = entrants[m.pair[side]], off = String(!!who.gone && !gone[1 - side]);
      node.classList.toggle('gone', !!who.gone);
      line.textContent = who.by ?? '';
      sleeve.setAttribute('aria-disabled', off);
      picture.classList.toggle('off', off === 'true');
      picture.setAttribute('aria-label', `Choose ${who.title}`); // for tools that read the page: a screen reader has the title below
      play.hidden = !!who.gone;
      labelPlay(side);
      foot.querySelector('.credit')?.remove(); // Play itself stays where it is, or it would lose the focus
      const credit = creditOf(who);
      if (credit) foot.append(credit);
    });
    lay();
    wheel.engrave(m.pair.map((slot) => entrants[slot].name), { soft: enter });
    wheel.rest({ off: gone[0] !== gone[1] });
    if (enter && !still()) meet(m.size);
    openAt = performance.now() + (enter ? GUARD : 0);
    if (!still()) matchAfter(cup).forEach(preload);
    if (focus || (held && lost())) { sides[0].sleeve.focus({ preventScroll: true }); if (!wasMatch) section.scrollTop = 0; }
  }
  /** The next pair, as far as it is known. */
  const matchAfter = (cup) => [0, 1].flatMap((side) => match(choose(cup, side))?.pair.map((slot) => entrants[slot]) ?? []);

  /** In the corner: what to do, until something was done; then the way back. */
  function turnCorner() {
    const next = game().cup.picks.length ? undoButton : store.waiting() ? lastButton : null;
    if (next ? corner.firstChild === next : false) return;
    if (next === lastButton) lastButton.setAttribute('aria-label', `Last cup. ${placeOf(store.waiting().cup)}`);
    corner.replaceChildren(next ?? question());
    stage.classList.toggle('is-first', !next);
  }

  /** The next two come in from their sides, and the last rounds announce themselves. */
  function meet(size) {
    const rows = stage.classList.contains('rows'), easing = 'cubic-bezier(.2,.8,.3,1)';
    sides.forEach(({ node }, side) => node.animate([{ transform: rows ? 'translateX(40px)' : `translateX(${side ? 40 : -40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: ENTER, easing }));
    if (size <= 4 && now().index === 0) heading.animate([{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing });
  }

  function announce(before = '') {
    const m = now();
    if (!m || screen !== 'match') return;
    const [a, b] = m.pair.map((slot) => spoken(entrants[slot]));
    say(`${before}${[roundName(m.size), place(m) && `match ${place(m)}`].filter(Boolean).join(', ')}. ${a}, or ${b}?`);
  }

  function pick(side, byWheel = false) {
    if (busy || (!byWheel && performance.now() < openAt) || isDone(game().cup)) return;
    const m = now(), who = entrants[m.pair[side]], other = entrants[m.pair[1 - side]];
    if (who.gone && !other.gone) { say('This one is no longer in the deck, so the other one stays.'); return; }
    sound.unlock();
    wheel.cancel(); // a tap on a picture while the dial turns: the visitor knew after all
    const cup = choose(game().cup, side), last = isDone(cup);
    if (!store.update({ cup })) { catchUp(); return; }
    let isNew = false;
    if (last && !who.gone) isNew = win(who.kind, who.id);
    dropPlayer();
    sides.forEach(({ node }, i) => { node.classList.remove('lit'); node.classList.add(i === side ? 'won' : 'lost'); });
    rail.render(cup);
    say(last ? `${who.title} wins the cup` : byWheel ? `The dial says ${who.title}` : `${who.title} stays`);
    hear(last ? 'chime' : 'clack');
    if (!still()) navigator.vibrate?.(last ? [30, 40, 70] : 12);
    finishAnswer = () => {
      const from = last && !still() ? sides[side].box.getBoundingClientRect() : null;
      render({ enter: true, focus: last && !away() });
      if (last) { desk.flood(); result.celebrate(isNew, from); share(); }
      else announce(`${who.title} stays. `);
    };
    if (byWheel) { busy = setTimeout(leave, SAID, side); return; }
    if (still()) { finishAnswer(); return; }
    leave(side);
  }
  let finishAnswer = null;
  /** The one that is out goes; the one that stays settles. */
  function leave(side) {
    if (still()) { finishAnswer(); return; }
    const { node: out } = sides[1 - side], rows = stage.classList.contains('rows');
    out.animate([{ transform: 'none', opacity: getComputedStyle(out).opacity }, { transform: rows ? 'translateX(-40px)' : `translateX(${side ? -40 : 40}px)`, opacity: 0 }], { duration: LEAVE - 20, easing: 'ease-in', fill: 'forwards' });
    sides[side].picture.animate([{ transform: 'scale(1)' }, { transform: 'scale(.975)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: LEAVE, easing: 'ease-out' });
    busy = setTimeout(finishAnswer, LEAVE);
  }

  /** The address of a finished cup is its link, so that copying the address works too. */
  function share() {
    const { kind, cup, by } = game();
    if (isDone(cup) && !away() && !peek) history.replaceState(null, '', `#cup=${encodeCup(kind, cup, by)}`);
  }
  const bareAddress = () => { if (location.hash.length > 5) history.replaceState(null, '', '#cup'); };

  async function cannotChoose(flick = 0) {
    if (busy || wheel.rolling || screen !== 'match') return;
    sound.unlock();
    dropPlayer();
    wheel.rest();
    say('The dial turns. Choose one yourself to stop it.');
    const side = await wheel.spin({ flick: Number(flick) || 0, onSide: (at) => sides.forEach(({ node }, i) => node.classList.toggle('lit', i === at)) });
    if (side === null) { // called off, by a tap on a picture, by Play, or by a new screen
      if (!busy) sides.forEach(({ node }) => node.classList.remove('lit'));
      return;
    }
    if (away()) { render(); return; }
    pick(side, true);
  }

  function takeBack() {
    if (busy || !game().cup.picks.length) return;
    wheel.cancel();
    peek = false;
    if (!store.update({ cup: undo(game().cup) })) { catchUp(); return; }
    bareAddress();
    render({ focus: screen !== 'match' });
    if (corner.contains(document.activeElement) || document.activeElement === document.body) (game().cup.picks.length ? undoButton : sides[0].sleeve).focus({ preventScroll: true });
    announce('Taken back. ');
  }

  // ---------- the video: one player for a match, and only after a tap ----------
  function watch(side) {
    if (busy) return;
    wheel.rest({ off: desk.state.off, dark: true });
    if (!player) {
      const host = el('div', 'player');
      video.replaceChildren(host);
      video.hidden = false;
      stage.classList.add('has-video');
      section.scrollTop = 0;
      player = createPlayer(host);
    }
    inside = side;
    sides.forEach(({ node, play }, i) => { node.classList.remove('lit'); node.classList.toggle('playing', i === side); play.textContent = i === side ? 'Close' : 'Play'; labelPlay(i); });
    player.play(entrants[now().pair[side]].video);
  }
  function closeVideo() {
    dropPlayer();
    wheel.rest({ off: desk.state.off });
  }

  // ---------- another cup ----------
  function openSheet() {
    wheel.cancel();
    sheet.open({ game: peek ? { ...game(), cup: game().friend } : game(), entrants, waiting: store.waiting() });
  }
  function start(kind, size) {
    peek = false;
    store.open({ kind, cup: createCup(deck.draw(kind, deck.fits(kind, size))), friend: null });
    load();
    bareAddress();
    render({ enter: true, focus: true });
    announce('New cup. ');
    whenPhotos();
  }
  /** Go on with the cup that was begun and left. */
  function goBack() {
    const waiting = store.waiting();
    if (!waiting) return;
    peek = false;
    store.open(store.find(waiting) ?? waiting);
    load();
    bareAddress();
    render({ enter: true, focus: true });
    announce();
    whenPhotos();
  }
  function play() {
    peek = false;
    render({ enter: true, focus: true });
    announce();
  }

  /** Another tab played this cup. Show where it is now; the longer game is never replaced by an older screen. */
  function catchUp() {
    showToast('This cup went on in another tab.');
    render({ focus: section.contains(document.activeElement) && !stage.contains(document.activeElement) });
    if (now() && decodeCup(location.hash.slice(5)).by === game().by) bareAddress(); // my finished cup, reopened over there
    share();
    announce();
  }
  addEventListener('storage', ({ key }) => {
    if (key !== null && key !== store.key) return;
    // An answer or a video on screen stays. The next tap finds out (store.update).
    if (busy || player || peek || screen === 'opening' || result.hasPlayer || !entrants.length || away()) return;
    if (store.refresh()) catchUp();
  });

  /** Artist photos load after the game. A cup that is faster than they are gets them when they are there. */
  let photoTimer = null;
  function whenPhotos(tries = 20) {
    clearTimeout(photoTimer);
    if (game()?.kind !== 'artist' || !deck.waitsForPhotos() || !tries) return;
    photoTimer = setTimeout(() => {
      if (deck.waitsForPhotos()) { whenPhotos(tries - 1); return; }
      load();
      if (!busy && !wheel.rolling && !player && screen !== 'opening') render();
    }, 250);
  }

  // ---------- the opening: something to say before the first match ----------
  let said = null;
  /** over: above the large words. text: below them. small: a sentence, not a number. hub, act: the one main thing. other: buttons for the rest. */
  function open({ over = '', large, text = '', small = false, hub, act = null, other = [] }) {
    dropPlayer();
    wheel.cancel();
    show('opening');
    const name = el('h2', 'cup-large');
    said = { name, large, small };
    opening.replaceChildren(...(over ? [el('p', 'cup-over', over)] : []), name, ...(text ? [el('p', 'cup-text', text)] : []), ...(other.length ? [el('div', 'pairs', ...other)] : []));
    layOpening();
    if (entrants.length) wheel.engrave(entrants.map((who) => who.name));
    desk.hub(hub, act, { off: !act });
    say([over, large, text].filter(Boolean).join('. '));
  }
  function layOpening() {
    const { side, short, x, w, h } = desk.area ?? {};
    if (!w) return;
    writeLines(said.name, fitName(said.large, { w: side ? Math.min(w - x, 900) : w - 2 * x, h: Math.max(80, h - (short ? 170 : 220)), top: said.small ? (side && !short ? 84 : 54) : side ? (short ? 62 : 144) : 120 }));
  }
  const goOn = () => (store.waiting() ? [button('text-btn', 'Go on with the last cup', goBack)] : []);
  function openFriend() {
    const { kind, cup } = game();
    open({
      over: 'A friend sent you a cup', large: `${cup.entrants.length} ${deck.plural(kind)}`, text: 'Choose for yourself, then see where you agree.', hub: 'Start', act: play,
      other: [button('text-btn', 'Just show their result', () => { peek = true; render({ focus: true }); }), ...goOn()],
    });
  }
  /** reason: a sentence, and maybe a second one that says what to do. */
  function openBroken(reason) {
    const [, large, text = ''] = /^(.+?)\.(?: (.+))?$/.exec(reason) ?? [null, reason];
    const { cup } = game(), begun = cup.picks.length > 0;
    open({ large, text, small: true, hub: isDone(cup) ? 'Your cup' : begun ? 'Go on' : 'New cup', act: () => { render({ enter: true, focus: true }); share(); announce(); } });
  }
  function openEmpty() {
    const n = deck.count('song');
    open({ large: 'Not enough songs', small: true, text: `A cup needs 8. There ${n === 1 ? 'is' : 'are'} ${n || 'none'} here yet.`, hub: 'New cup' });
  }

  // ---------- links ----------
  /** A link in the address: open the cup it names. -> what is wrong with it (broken), or what to say about it (note). */
  function openLink(payload) {
    const link = decodeCup(payload);
    if (!link.ok) return { broken: link.reason };
    if (!link.cup.entrants.some((code) => deck.has(link.kind, code))) {
      return { broken: `None of these ${deck.plural(link.kind)} are in the ${config.label} deck. The link may be for other music.` };
    }
    const mine = store.find(link);
    // Equal choices do not make it mine: a friend can answer with the same ones. The mark does (link.js).
    const own = !!mine && isDone(link.cup) && (link.by ?? null) === mine.by;
    const friend = !own && isDone(link.cup) ? link.cup : mine?.friend ?? null;
    store.open({ kind: link.kind, cup: mine?.cup ?? createCup(link.cup.entrants), by: mine?.by, friend });
    return { note: own && link.cup.picks.join() !== mine.cup.picks.join() ? 'This is your own link, from before you changed this cup.' : '' };
  }

  return {
    resume(payload) {
      let link = {};
      if (payload) {
        if (peek) { peek = false; drawn = ''; }
        link = openLink(payload);
        if (link.broken) bareAddress();
      } else store.refresh();
      if (!game()) {
        const size = deck.fits('song', 16);
        if (!size) { openEmpty(); return; }
        store.open({ kind: 'song', cup: createCup(deck.draw('song', size)), friend: null });
      }
      const { cup, friend } = game();
      if (drawn !== stateOf(game()) || link.broken) {
        load();
        if (link.broken) { drawn = ''; openBroken(link.broken); } else if (friend && !cup.picks.length) { drawn = stateOf(game()); openFriend(); } else {
          render({ enter: !isDone(cup) });
          announce();
        }
      }
      if (link.note) result.note(link.note);
      if (!link.broken && (!payload || isDone(cup))) share();
      whenPhotos();
    },
    /** Off screen. An answer on screen is finished at once; a dial that turns is called off, nothing is chosen. */
    stop() {
      if (busy) { clearTimeout(busy); finishAnswer(); }
      if (wheel.rolling) { wheel.cancel(); render(); }
      clearTimeout(photoTimer);
      player?.pause();
      result.stop();
    },
  };
}
