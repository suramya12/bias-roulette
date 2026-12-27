// The cup on screen: one match at a time, the dial for "Can't choose", and the way to the result.
// The rules are in rules.js, the sizes in layout.js. A choice counts and is saved the moment it is made; what follows is
// only motion, so a reload or another mode in the middle of it loses nothing.
//
// One of three screens is there: an opening (a friend's cup, a link that does not work), the match, or the result. On all
// of them the hub is the one thing to press. What is needed now and then is in the sheet behind "Cups".
import { reduced } from '../cards.js';
import { showToast } from '../../../src/toast.js';
import { choose, createCup, isDone, match, roundName, undo } from './rules.js';
import { decodeCup, encodeCup } from './link.js';
import { createStore, keyOf, withDial } from './store.js';
import { createToday } from './today.js';
import { createWheel } from './wheel.js';
import { createResult } from './result.js';
import { createRail, createSheet, placeOf } from './sheet.js';
import { headOf, matchLayout, videoLayout } from './layout.js';
import { EASE, button, createDeck, creditOf, el, fill, linesIn, preload, setPlay, setSizes, slide, spoken, titleIn, writeLines } from './parts.js';
import { fitName } from '../type.js';

// ms: the one that is out goes, the next two come. Together under 400
const LEAVE = 130, ENTER = 180;
// ms: how long the answer of the dial stands
const SAID = 1000;
// how long nothing is said while a cup comes
const SLOW = 400;
// px: a line of the credit of a photo, 14px at 1.3 (look.css)
const CREDIT = 18.2;
// a second tap meant for the last pair must not choose from the new one
const GUARD = 180;
// ms: nor may a press that was meant for "New cup" or "Start" let the dial choose, when the cup came a moment later
const BEGUN = 500;

export function createView(section, context) {
  const { config, sound, win, createPlayer, early } = context, desk = context.desk(section);
  const deck = createDeck(context), store = createStore(config.storage + '.cup'), today = createToday(context);
  /** Is it today's cup, then what is played of it counts for the day. */
  const noteDay = () => today.follow(game(), (code) => { const who = deck.entrant('song', code); return who.gone ? null : who.name; });
  const away = () => !!section.closest('[hidden]');
  const still = () => reduced.matches || document.hidden || away();

  // ---------- the page ----------
  const live = el('p', 'sr-only');
  live.setAttribute('role', 'status');
  const heading = el('h2', 'cup-round'), more = button('text-btn cup-more', 'Cups', openSheet);
  more.setAttribute('aria-haspopup', 'dialog');
  const count = el('span', 'cup-count'), corner = el('span', 'cup-corner');
  const undoButton = button('text-btn cup-undo', 'Undo', takeBack), lastButton = button('text-btn cup-last', 'Last cup', goBack);
  const rail = createRail(), sides = [0, 1].map(createSide);
  const video = el('div', 'cup-video'), pair = el('div', 'cup-pair', sides[0].node, sides[1].node);
  video.hidden = true;
  const stage = el('div', 'cup-stage', el('div', 'cup-head', heading, count, corner, more), rail.node, video, pair);
  const opening = el('div', 'cup-opening');
  stage.hidden = opening.hidden = true;
  const wheel = createWheel(desk, { onPress: ({ timeStamp }) => { if (timeStamp >= dialAt) cannotChoose(); } });
  const sheet = createSheet({ deck, onStart: start, onBack: goBack });
  const result = createResult({ section, context, deck, onUndo: takeBack, onPlay: () => play(), onSheet: openSheet, onBack: goBack, onWatch: (on) => desk.hub('New cup', again, { dark: on }) });
  section.replaceChildren(live, opening, stage, result.node, sheet.node);
  section.classList.add('cup');

  desk.on.tick = (index) => wheel.tick(index);
  desk.on.flick = (speed) => { if (screen !== 'match' || desk.state.off || busy) return false; cannotChoose(speed); return true; };
  desk.on.place = () => { wheel.place(); if (screen === 'match') lay(); else if (screen === 'over') result.lay(); else if (screen === 'opening') layOpening(); };

  // 'opening' | 'match' | 'over'
  let screen = null;
  // by slot
  let entrants = [];
  // looking at a friend's result without having played
  let peek = false;
  // the timer that ends the answer on screen
  let busy = null;
  // from when on a tap, and the hub, count
  let openAt = 0, dialAt = 0;
  // inside: the side whose video is in the player
  let player = null, inside = -1;
  const game = () => store.current();
  // The entrants were made before the first video, with photos in a light size.
  let light = false;
  const load = () => { light = early(); entrants = game().cup.entrants.map((code) => deck.entrant(game().kind, code)); };
  const now = () => match(game().cup);
  let asked = 0;
  /**
   * Go on once something has come: at once when it is here(). ask(): fetch it. The screen stays as it is, and only when that takes
   * long, or fails, it says so. Only the last question counts. coming, lost: what it says then. other(): buttons for who does not want to wait.
   */
  function whenHere({ here, ask, coming, lost, other = () => [] }, then) {
    const mine = ++asked, go = (act) => () => { clearTimeout(slow); if (mine === asked) act(); };
    if (here()) { then(); return; }
    // What was on screen is gone then: whoever comes back to that cup needs it drawn again.
    const wait = (what) => { drawn = ''; open(what); };
    const slow = setTimeout(() => { if (mine === asked) wait({ large: coming, small: true, hub: 'Loading' }); }, screen ? SLOW : 0);
    ask().then(go(then), go(() => {
      wait({ large: lost, small: true, text: 'Check the connection, then try again.', hub: 'Try again', retry: true, other: other(), act: () => whenHere({ here, ask, coming, lost, other }, then) });
    }));
  }
  /** Go on once everybody in this cup is known: at once most of the time. */
  const whenKnown = ({ kind, cup }, then) => whenHere({ here: () => deck.knows(kind, cup.entrants), ask: () => deck.know(kind, cup.entrants), coming: 'Getting the cup', lost: 'This cup did not load' }, then);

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
      // a held Enter is one choice
      if (event.repeat && event.key !== 'Tab') event.preventDefault();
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

  /** Two choices beside a video, as cup.css has them: verb and title run on, then a line for who made it, then "Play". A line is between the two. */
  const wordsBeside = (who) => (w, snug) => who.reduce((high, one) => {
    const title = linesIn(`Choose ${one.name}`, w, '600 15px') * 19;
    return high + (snug ? title + 44 : Math.max(44, title + (one.by ? 20 : 0)) + 44);
  }, 1);
  /** Everything that depends on the window: from numbers alone, before the browser lays anything out. */
  function lay() {
    const area = desk.area, m = now();
    if (!area || !m) return;
    const who = m.pair.map((slot) => entrants[slot]), people = deck.people(game().kind), large = m.size <= 4;
    const small = area.side && !area.short ? 17 : 15, line = small === 17 ? 24 : 20;
    // Film and singers in a narrow letter where that saves a line, which goes to the picture, or where a word needs it.
    const byIn = (one, w) => { const [wide, long] = ['400', '400 condensed'].map((font) => (one.by ? linesIn(one.by, w, `${font} ${small}px`) : 0)); return { long: long < wide, lines: Math.min(area.wide && !area.side ? 5 : 4, wide, long) }; };
    const measure = (w, top) => Math.max(...who.map((one) => { const { size, lines } = titleIn(one, w, top); return Math.ceil(lines.length * size * 1.06) + byIn(one, w).lines * line; }));
    const box = matchLayout(area, { people, large, credit: who.some((one) => one.photo) ? 48 : 0, measure }), film = videoLayout(area, wordsBeside(who));
    setSizes(stage, { pw: box.w, ph: box.h, lead: box.lead, gap: box.gap, by: small, line, headline: headOf(area, large).line, vw: film.w, vh: film.h, vlead: film.lead });
    for (const [name, on] of Object.entries({ rows: box.rows, beside: box.beside, large, roomy: !!area.wide && !area.side, narrow: area.w < 350, under: !!film.under, snug: !!film.snug })) stage.classList.toggle(name, on);
    sides.forEach(({ title, by, foot, box: frame }, i) => {
      const name = titleIn(who[i], box.text, box.top), makers = byIn(who[i], box.text);
      writeLines(title, name);
      by.classList.toggle('long', makers.long);
      // Whose photo it is gets every line that is free between "Play" and the licence.
      const free = box.h - Math.max(44, name.lines.length * name.size * 1.06 + makers.lines * line) - 44, names = Math.min(5, Math.floor(free / CREDIT) - 1);
      foot.classList.toggle('tall', names > 1);
      foot.style.setProperty('--names', Math.max(1, names));
      const of = `${who[i].code}${box.w}${box.h}${!!who[i].photo}`;
      if (frame.dataset.of !== of) fill(frame, who[i], box);
      frame.dataset.of = of;
    });
    placeTap();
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
    showPlaying();
  }
  function showPlaying() {
    const m = entrants.length ? now() : null;
    sides.forEach(({ node, play }, i) => { node.classList.toggle('playing', i === inside); if (m) setPlay(play, i === inside, entrants[m.pair[i]]); });
  }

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
    if (light && !early()) load();
    sides.forEach(({ node }) => { node.classList.remove('won', 'lost', 'lit'); node.getAnimations().forEach((motion) => motion.cancel()); });
    if (isDone(cup) || peek) {
      wheel.cancel();
      show('over');
      desk.hub('New cup', again);
      result.render({ kind, cup: peek ? friend : cup, by, friend: peek ? null : friend, entrants, peek, waiting: store.waiting(), today: peek ? null : today.about(game()) });
      wheel.engrave(result.four().map((who) => who.name), { at: 0 });
      if (focus || (held && lost())) result.focus();
      return;
    }
    result.clear();
    show('match');
    const m = match(cup), gone = m.pair.map((slot) => entrants[slot].gone);
    heading.textContent = roundName(m.size);
    count.replaceChildren(...(place(m) ? [el('span', 'sr-only', 'Match '), place(m)] : []));
    rail.render(cup);
    turnCorner();
    sides.forEach(({ node, picture, sleeve, by: line, play, foot }, side) => {
      const who = entrants[m.pair[side]], off = String(!!who.gone && !gone[1 - side]);
      node.classList.toggle('gone', !!who.gone);
      line.textContent = who.by ?? '';
      sleeve.setAttribute('aria-disabled', off);
      picture.classList.toggle('off', off === 'true');
      // for tools that read the page: a screen reader has the title below
      picture.setAttribute('aria-label', `Choose ${who.title}`);
      play.hidden = !!who.gone;
      // Play itself stays where it is, or it would lose the focus
      foot.querySelector('.credit')?.remove();
      const credit = creditOf(who);
      if (credit) foot.append(credit);
    });
    lay();
    wheel.engrave(m.pair.map((slot) => entrants[slot].name), { soft: enter });
    wheel.rest({ off: gone[0] !== gone[1] });
    if (enter && !still()) meet(m.size);
    openAt = performance.now() + (enter ? GUARD : 0);
    // The first two photos have the connection to themselves, until the visitor begins to choose.
    if (!still() && !(light && deck.people(kind) && !cup.picks.length)) matchAfter(cup).forEach(preload);
    if (focus || (held && lost())) { sides[0].sleeve.focus({ preventScroll: true }); if (!wasMatch) section.scrollTop = 0; }
  }
  /** The next pair, as far as it is known. */
  const matchAfter = (cup) => [0, 1].flatMap((side) => match(choose(cup, side))?.pair.map((slot) => entrants[slot]) ?? []);

  /** In the corner: what to do, or which wheel this is from, until something was done; then the way back. */
  function turnCorner() {
    const source = sourceOf(game()), next = game().cup.picks.length ? undoButton : store.waiting() && !source ? lastButton : null;
    if (next && corner.firstChild === next) return;
    if (next === lastButton) lastButton.setAttribute('aria-label', `Last cup. ${placeOf(store.waiting().cup)}`);
    corner.replaceChildren(next ?? (source ? el('span', 'cup-source', source) : el('span', 'cup-ask', 'Choose one')));
  }

  /** The next two come in from their sides, and the last rounds announce themselves. */
  function meet(size) {
    const rows = stage.classList.contains('rows');
    sides.forEach(({ node }, side) => node.animate(slide(`translateX(${rows || side ? 40 : -40}px)`), { duration: ENTER, easing: EASE }));
    if (size <= 4 && now().index === 0) heading.animate(slide('translateY(16px)'), { duration: ENTER, easing: EASE });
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
    // a tap on a picture while the dial turns: the visitor knew after all
    wheel.cancel();
    const cup = choose(game().cup, side), last = isDone(cup);
    if (!store.update({ cup, dial: withDial(game(), byWheel) })) { catchUp(); return; }
    noteDay();
    let isNew = false;
    if (last && !who.gone) isNew = win(who.kind, who.id);
    dropPlayer();
    sides.forEach(({ node }, i) => { node.classList.remove('lit'); node.classList.add(i === side ? 'won' : 'lost'); });
    rail.render(cup);
    say(last ? `${who.title} wins the cup` : byWheel ? `The dial says ${who.title}` : `${who.title} stays`);
    if (!away()) sound[last ? 'chime' : 'clack']();
    if (!still()) navigator.vibrate?.(last ? [30, 40, 70] : 12);
    finishAnswer = () => {
      const from = last && !still() ? sides[side].box.getBoundingClientRect() : null;
      render({ enter: true, focus: last && !away() });
      if (last) { desk.flood(); result.celebrate(isNew, from); share(); }
      else announce(`${who.title} stays. `);
    };
    if (byWheel) { busy = setTimeout(leave, SAID, side); return; }
    leave(side);
  }
  let finishAnswer = null;
  /** The one that is out goes; the one that stays settles. */
  function leave(side) {
    if (still()) { finishAnswer(); return; }
    const { node: out } = sides[1 - side], rows = stage.classList.contains('rows');
    out.animate([{ transform: 'none' }, { transform: `translateX(${rows || side ? -40 : 40}px)`, opacity: 0 }], { duration: LEAVE - 20, easing: 'ease-in', fill: 'forwards' });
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
    // called off, by a tap on a picture, by Play, or by a new screen
    if (side === null) { if (!busy) unlight(); } else if (away()) render(); else pick(side, true);
  }

  const unlight = () => sides.forEach(({ node }) => node.classList.remove('lit'));

  function takeBack() {
    if (busy || !game().cup.picks.length) return;
    wheel.cancel();
    peek = false;
    if (!store.update({ cup: undo(game().cup) })) { catchUp(); return; }
    noteDay();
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
      player = createPlayer(host, { onBlocked: placeTap });
    }
    inside = side;
    unlight();
    showPlaying();
    player.play(entrants[now().pair[side]].video);
  }
  /**
   * Autoplay is blocked: "Tap to play" takes the place of "Close" until the video plays. Under the video it would push the
   * second choice off a small phone. It stays there only where the words are under the video too, so that both are in view.
   */
  function placeTap() {
    const tap = stage.querySelector('.tap-to-play');
    if (!tap) return;
    const { play } = sides[inside], held = [play, tap].includes(document.activeElement);
    (stage.classList.contains('under') ? video.firstChild : play).after(tap);
    if (held) tap.focus();
  }
  function closeVideo() {
    dropPlayer();
    wheel.rest({ off: desk.state.off });
  }

  // ---------- another cup ----------
  function openSheet() {
    wheel.cancel();
    sheet.open({ game: peek ? { ...game(), cup: game().friend } : game(), entrants, waiting: store.waiting(), source: peek ? null : sourceOf(game()) });
  }
  // chosen: the visitor wanted the best known ones although a wheel is on. The next cup is one of them too.
  const draw = (kind, size, from, chosen) => ({ kind, cup: createCup(deck.draw(kind, size, from)), friend: null, ...(from === 'mine' ? { from: deck.source } : chosen ? { from } : {}) });
  function start(kind, size, from = 'all', chosen = false) {
    const next = draw(kind, deck.fits(kind, size, from), from, chosen);
    whenKnown(next, () => { store.open(next); begin(from === 'mine' ? `New cup, ${sourceOf(next).toLowerCase()}. ` : 'New cup. '); });
  }
  /** The wheel a cup was drawn from, in words. */
  const sourceOf = ({ from }) => ({ mine: 'From my wheel', spin: 'Unfinished only' })[from];
  /** Nobody said what the next cup is of, and Spin has a wheel on: then it is of that. With too few on it, it is one of the best known, and that is said. */
  function likeSpin(kind, size, then) {
    const best = `Top ${deck.count(kind)}`;
    whenHere({ here: () => false, ask: () => deck.gather(), coming: 'Getting your wheel', lost: 'Your wheel did not load', other: () => [button('text-btn', `Cup from the ${best}`, () => then('all'))] }, () => {
      const n = deck.count(kind, 'mine'), many = deck.plural(kind);
      if (deck.fits(kind, size, 'mine')) { then('mine'); return; }
      showToast(!n && deck.allWon ? `You have won everything on your wheel. This cup is from the ${best}.` : `Your wheel has ${n || 'no'} ${n === 1 ? many.slice(0, -1) : many}, and a cup needs 8. This one is from the ${best}.`);
      then('all');
    });
  }
  /** Another one like the cup on screen. One from a wheel is drawn from the same wheel as it is now, which may have changed. */
  function again() {
    const { kind, cup, from } = game(), size = cup.entrants.length, best = `Top ${deck.count(kind)}`;
    if (!from && deck.mine.on) { likeSpin(kind, size, (source) => start(kind, size, source)); return; }
    if (!from || from === 'all') { start(kind, size, 'all', !!from); return; }
    if (from === 'mine' && !deck.marked) { start(kind, size); showToast(`There is no wheel now. This cup is from the ${best}.`); return; }
    whenHere({ here: () => false, ask: () => deck.gather(from), coming: 'Getting your wheel', lost: 'Your wheel did not load', other: () => [button('text-btn', `Cup from the ${best}`, () => start(kind, size))] }, () => {
      if (deck.fits(kind, size, 'mine') === size) {
        start(kind, size, 'mine');
        if (deck.source !== from) showToast('This cup is from My wheel, like Spin.');
        return;
      }
      open({
        large: 'Your wheel is too small', small: true, text: `A cup of ${size} needs ${size} ${deck.plural(kind)}. Your wheel has ${deck.count(kind, 'mine') || 'none'}.`,
        hub: best, act: () => start(kind, size), other: [button('text-btn', 'Choose another cup', openSheet)],
      });
      drawn = '';
    });
  }
  /** Go on with the cup that was begun and left. */
  function goBack() {
    const waiting = store.waiting();
    if (waiting) whenKnown(waiting, () => { store.open(store.find(waiting) ?? waiting); begin(); });
  }
  /** The cup in the store comes on screen, because a button was pressed. */
  function begin(words) {
    whenKnown(game(), () => { load(); bareAddress(); play(words); });
  }
  function play(words) {
    peek = false;
    render({ enter: true, focus: true });
    dialAt = performance.now() + BEGUN;
    announce(words);
  }

  /** Another tab played this cup. Show where it is now; the longer game is never replaced by an older screen. */
  function catchUp() {
    showToast('This cup went on in another tab.');
    render({ focus: section.contains(document.activeElement) && !stage.contains(document.activeElement) });
    // my finished cup, reopened over there
    if (now() && decodeCup(location.hash.slice(5)).by === game().by) bareAddress();
    share();
    announce();
  }
  addEventListener('storage', ({ key }) => {
    if (key !== null && key !== store.key) return;
    // An answer or a video on screen stays. The next tap finds out (store.update).
    if (busy || player || peek || screen === 'opening' || result.hasPlayer || !entrants.length || away()) return;
    if (store.refresh()) catchUp();
  });

  /** A result that stayed open, or that the visitor comes back to, knows the new day. */
  const renew = () => { if (screen === 'over' && game()) result.renew(today.about(game())); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renew(); });

  // ---------- the opening: something to say before the first match ----------
  let said = null;
  /** over: above the large words. text: below them. small: a sentence, not a number. hub, act: the one main thing. other: buttons for the rest. */
  function open({ over = '', large, text = '', small = false, hub, act = null, retry = false, other = [] }) {
    dropPlayer();
    result.clear();
    wheel.cancel();
    show('opening');
    const name = el('h2', 'cup-large');
    said = { name, large, small };
    opening.replaceChildren(...(over ? [el('p', 'cup-over', over)] : []), name, ...(text ? [el('p', 'cup-text', text)] : []), ...(other.length ? [el('div', 'pairs', ...other)] : []));
    layOpening();
    if (entrants.length) wheel.engrave(entrants.map((who) => who.name));
    desk.hub(hub, act, { off: !act, retry });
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
      over: 'A friend sent you a cup', large: `${cup.entrants.length} ${deck.plural(kind)}`, text: 'Choose for yourself, then see where you agree.', hub: 'Start', act: () => play(),
      other: [button('text-btn', 'Just show their result', () => { peek = true; render({ focus: true }); }), ...goOn()],
    });
  }
  /** reason: a sentence, and maybe a second one that says what to do. */
  function openBroken(reason) {
    const [, large, text = ''] = /^(.+?)\.(?: (.+))?$/.exec(reason) ?? [null, reason];
    const { cup } = game(), begun = cup.picks.length > 0;
    open({ large, text, small: true, hub: isDone(cup) ? 'Your cup' : begun ? 'Go on' : 'New cup', act: () => { play(); share(); } });
  }
  function openEmpty() {
    const n = deck.count('song');
    open({ large: 'Not enough songs', small: true, text: `A cup needs 8. There ${n === 1 ? 'is' : 'are'} ${n || 'none'} here yet.`, hub: 'New cup' });
  }

  // ---------- links, and coming to this mode ----------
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
    // Which matches the dial decided and which wheel it came from stay with it.
    store.open({ ...mine, kind: link.kind, cup: mine?.cup ?? createCup(link.cup.entrants), by: mine?.by, friend });
    noteDay();
    return { note: own && link.cup.picks.join() !== mine.cup.picks.join() ? 'This is your own link, from before you changed this cup.' : '' };
  }

  /** "Today's cup" on the home page. -> false when it is another side's turn: the page is on its way there. */
  function openToday() {
    const { side, cup } = today.open();
    if (side) { location.replace(`../${side}/#cup=today`); return false; }
    bareAddress();
    if (!cup) return true;
    const wanted = decodeCup(cup);
    store.open(store.find(wanted) ?? { kind: wanted.kind, cup: wanted.cup, friend: null });
    return true;
  }

  function resume(payload) {
    let link = {}, ofToday = false;
    if (payload === 'today') {
      if (peek) { peek = false; drawn = ''; }
      if (!openToday()) return;
      ofToday = true;
      payload = null;
    }
    if (payload) {
      if (peek) { peek = false; drawn = ''; }
      link = openLink(payload);
      if (link.broken) bareAddress();
    } else store.refresh();
    if (!game()) {
      const size = deck.fits('song', 16);
      if (!size) { openEmpty(); return; }
      // A link that does not work is still to be told: whoever got it from a friend would take this cup for theirs.
      const first = (from) => { store.open(draw('song', deck.fits('song', size, from), from)); arrive({ link }); };
      if (deck.mine.on) likeSpin('song', size, first); else first('all');
      return;
    }
    arrive({ link, ofToday, payload });
  }
  /** The cup in the store comes on screen, or first what there is to say about the link that led here. */
  function arrive({ link, ofToday = false, payload = null }) {
    whenKnown(game(), () => {
      // with the name of the champion, which may be a song that left the Top 100 since
      if (ofToday) noteDay();
      const { cup, friend } = game();
      if (drawn !== stateOf(game()) || link.broken) {
        load();
        if (link.broken) { drawn = ''; openBroken(link.broken); } else if (friend && !cup.picks.length) { drawn = stateOf(game()); openFriend(); } else {
          render({ enter: !isDone(cup) });
          announce();
        }
      } else renew();
      if (link.note) result.note(link.note);
      if (!link.broken && (!payload || isDone(cup))) share();
    });
  }

  return {
    /** The codes in a link say nothing by themselves: what stands behind them comes first. */
    resume(payload) {
      const link = payload && decodeCup(payload);
      if (link?.ok) whenKnown(link, () => resume(payload)); else resume(payload);
    },
    /** Off screen. An answer on screen is finished at once; a dial that turns is called off, nothing is chosen. */
    stop() {
      asked++;
      if (busy) { clearTimeout(busy); finishAnswer(); }
      if (wheel.rolling) { wheel.cancel(); render(); }
      player?.pause();
      result.stop();
    },
  };
}
