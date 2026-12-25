// The cup on screen: one match at a time, the wheel for "Can't choose", undo, and the way to the result.
// The rules are in rules.js. A choice counts and is saved the moment it is made; what follows is only motion,
// so a reload or another mode in the middle of it loses nothing.
import { reduced } from '../cards.js';
import { bracket, choose, createCup, isDone, match, matchCount, roundName, undo } from './rules.js';
import { decodeCup, encodeCup } from './link.js';
import { createStore, keyOf } from './store.js';
import { createDisc } from './disc.js';
import { createRail, drawBracket } from './bracket.js';
import { createResult } from './result.js';
import { ICONS, button, createDeck, creditOf, el, icon, record, sleeveFace, spoken } from './parts.js';

const SIZE_CHOICES = [8, 16, 32];
const HOLD = 640, HOLD_WHEEL = 1100, HOLD_FINAL = 1100, HOLD_CALM = 420; // how long an answer stays on screen
const GUARD = 220; // a second tap meant for the last pair must not choose from the new one

export function createView(section, context) {
  const { config, sound, win, createPlayer } = context;
  const deck = createDeck(context);
  const store = createStore(config.storage + '.cup');
  const away = () => !!section.closest('[hidden]');
  const hear = (name, ...args) => { if (!away()) sound[name](...args); };

  // ---------- the page ----------
  const note = el('div', 'cup-note');
  note.setAttribute('role', 'status');
  const heading = el('h2', 'cup-round'), count = el('span', 'cup-count'), ask = el('p', 'cup-ask');
  const live = el('p', 'sr-only');
  live.setAttribute('role', 'status');
  const rail = createRail();
  const sides = [0, 1].map(createSide);
  const disc = createDisc({ onPress: cannotChoose });
  const undoButton = button('ghost cup-undo', '', takeBack);
  undoButton.append(icon(ICONS.undo), 'Undo');
  const freshButton = button('ghost cup-fresh', '', () => { const { kind, cup } = store.current(); start(kind, cup.entrants.length); });
  freshButton.append(icon(ICONS.fresh), 'New draw');
  const video = el('div', 'cup-video');
  video.hidden = true;
  const middle = el('div', 'cup-middle', video, el('div', 'cup-desk', undoButton, disc.node, freshButton));
  const pair = el('div', 'cup-pair', sides[0].node, middle, sides[1].node);
  const chips = el('div', 'cup-set');
  const tree = el('details', 'chart-box cup-tree', el('summary', '', el('span', '', 'Bracket')));
  const stage = el('div', 'cup-stage', el('div', 'cup-head', heading, count), rail.node, ask, pair, chips, tree);
  const result = createResult({
    context, deck, onUndo: takeBack, onFresh: () => { const { kind, cup } = store.current(); start(kind, cup.entrants.length); },
    onPlay: () => { peek = false; render({ enter: true, focus: true }); },
  });
  section.replaceChildren(live, note, stage, result.node);
  section.classList.add('cup');

  let entrants = [];      // by slot
  let peek = false;       // looking at a friend's result without having played
  let busy = null;        // the timer that ends the answer on screen
  let openAt = 0;
  let player = null;
  const game = () => store.current();
  const load = () => { entrants = game().cup.entrants.map((code) => deck.entrant(game().kind, code)); };

  /** One side of the match. The elements stay for the whole cup, so the keyboard stays where it is. */
  function createSide(side) {
    const sleeve = button('cup-sleeve', '', () => pick(side));
    sleeve.addEventListener('keydown', (event) => {
      if (event.repeat && event.key !== 'Tab') event.preventDefault(); // a held Enter is one choice
      const other = { ArrowLeft: 0, ArrowRight: 1 }[event.key];
      if (other === undefined) return;
      event.preventDefault();
      sides[other].sleeve.focus();
    });
    const play = button('ghost cup-play', '', () => watch(side));
    play.append(icon(ICONS.play), 'Play');
    const under = el('div', 'cup-under', play);
    const node = el('div', `cup-side ${side ? 'cup-b' : 'cup-a'}`, record(), sleeve, under);
    return { node, sleeve, play, under };
  }

  // ---------- one match ----------
  const say = (text) => { live.textContent = text; };
  const question = (kind, last) => (kind === 'song' ? (last ? 'The last two. Which one is yours?' : 'Tap the one that stays')
    : config.noun === 'title' ? 'Which one next?' : 'Whose video next?');
  const now = () => match(game().cup);
  const place = ({ index, of }) => (of === 1 ? '' : `Match ${index + 1} of ${of}`);

  function dropPlayer() {
    player?.destroy();
    player = null;
    video.hidden = true;
    video.replaceChildren();
    pair.classList.remove('has-video');
  }

  function render({ enter = false, focus = false } = {}) {
    clearTimeout(busy);
    busy = null;
    dropPlayer();
    const { kind, cup, friend } = game();
    const over = isDone(cup) || peek;
    stage.hidden = over;
    result.node.hidden = !over;
    section.classList.toggle('is-over', over);
    if (over) {
      disc.rest();
      result.render({ kind, cup: peek ? friend : cup, friend: peek ? null : friend, entrants, peek });
      if (focus) result.focus();
      return;
    }
    result.clear();
    const m = match(cup), last = m.of === 1;
    heading.textContent = roundName(m.size);
    count.textContent = place(m);
    stage.classList.toggle('is-final', last);
    ask.textContent = question(kind, last);
    rail.render(cup);
    const gone = m.pair.map((slot) => entrants[slot].gone);
    sides.forEach(({ node, sleeve, play, under }, side) => {
      const who = entrants[m.pair[side]];
      node.classList.remove('won', 'lost', 'lit');
      node.classList.toggle('gone', !!who.gone);
      sleeve.replaceChildren(...sleeveFace(who), Object.assign(el('span', 'cup-letter', 'AB'[side]), { ariaHidden: 'true' }));
      sleeve.setAttribute('aria-disabled', String(!!who.gone && !gone[1 - side]));
      play.hidden = !!who.gone;
      play.setAttribute('aria-label', `Play ${spoken(who)}`);
      under.replaceChildren(play, ...[creditOf(who)].filter(Boolean));
    });
    disc.rest(gone[0] !== gone[1]);
    const back = store.waiting();
    undoButton.setAttribute('aria-disabled', String(!cup.picks.length));
    renderChips();
    if (tree.open) renderTree();
    if (enter && !reduced.matches && !document.hidden) meet(last);
    openAt = performance.now() + (enter ? GUARD : 0);
    if (!cup.picks.length && back && !note.childElementCount) offerBack(back);
  }

  /** The two sleeves come in from their sides and meet. */
  function meet(last) {
    sides.forEach(({ node }, side) => {
      const from = side ? 1 : -1;
      node.animate([
        { transform: `translateX(${from * (last ? 90 : 56)}px) rotate(${from * 5}deg)`, opacity: 0 },
        { transform: `translateX(${from * -5}px) rotate(0deg)`, opacity: 1, offset: 0.7 },
        { transform: 'none', opacity: 1 },
      ], { duration: last ? 620 : 380, easing: 'cubic-bezier(.2,.8,.3,1)' });
    });
    disc.node.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)', offset: 0.75 }, { transform: 'scale(1)' }], { duration: last ? 760 : 480, easing: 'ease-out' });
  }

  function announce(before = '') {
    const m = now();
    if (!m) return;
    const [a, b] = m.pair.map((slot) => spoken(entrants[slot]));
    say(`${before}${[roundName(m.size), place(m)].filter(Boolean).join(', ')}. ${a}, or ${b}?`);
  }

  function pick(side, byWheel = false) {
    if (busy || performance.now() < openAt || isDone(game().cup)) return;
    const m = now(), who = entrants[m.pair[side]], other = entrants[m.pair[1 - side]];
    if (who.gone && !other.gone) { ask.textContent = 'This one is no longer in the deck, so the other one stays.'; return; }
    sound.unlock();
    disc.cancel(); // a tap on a sleeve while the wheel turns: the visitor knew after all
    clearNote();
    dropPlayer();
    const cup = choose(game().cup, side), last = isDone(cup);
    store.update({ cup });
    let isNew = false;
    if (last && !who.gone) isNew = win(who.kind, who.id);
    sides.forEach(({ node }, i) => { node.classList.remove('lit'); node.classList.add(i === side ? 'won' : 'lost'); });
    ask.textContent = last ? `${who.title} wins the cup` : byWheel ? `The wheel says ${who.title}` : `${who.title} stays`;
    rail.render(cup);
    hear(last ? 'fanfare' : 'clack', 'legendary');
    if (!last) hear('chime');
    if (!reduced.matches && !away()) navigator.vibrate?.(last ? [30, 40, 70] : 12);
    const next = () => {
      const inside = stage.contains(document.activeElement);
      render({ enter: true, focus: last && !away() });
      if (last) finish(isNew);
      else { if (inside && document.activeElement === document.body) sides[side].sleeve.focus({ preventScroll: true }); announce(`${who.title} stays. `); }
    };
    finishAnswer = next;
    busy = setTimeout(next, reduced.matches ? HOLD_CALM : last ? HOLD_FINAL : byWheel ? HOLD_WHEEL : HOLD);
  }
  let finishAnswer = null;

  function finish(isNew) {
    result.celebrate(isNew);
    share();
  }
  /** The address of a finished cup is its link, so that copying the address works too. */
  function share() {
    const { kind, cup } = game();
    if (isDone(cup) && !away()) history.replaceState(null, '', `#cup=${encodeCup(kind, cup)}`);
  }

  async function cannotChoose() {
    if (busy || disc.rolling) return;
    sound.unlock();
    dropPlayer();
    clearNote();
    ask.textContent = 'The wheel decides…';
    say('The wheel turns. Choose a side yourself to stop it.');
    const side = await disc.spin({
      onSide: (at) => sides.forEach(({ node }, i) => node.classList.toggle('lit', i === at)),
      onPeg: () => hear('tick'),
    });
    if (side === null) { sides.forEach(({ node }) => node.classList.remove('lit')); return; }
    if (away()) { disc.rest(); return; }
    pick(side, true);
  }

  function takeBack() {
    if (busy || !game().cup.picks.length) return;
    disc.cancel();
    peek = false;
    store.update({ cup: undo(game().cup) });
    if (location.hash.length > 5) history.replaceState(null, '', '#cup');
    clearNote();
    render({ focus: false });
    if (!stage.contains(document.activeElement)) sides[0].sleeve.focus({ preventScroll: true });
    announce('Taken back. ');
  }

  // ---------- the video: one player for a match, and only after a tap ----------
  function watch(side) {
    if (busy) return;
    disc.cancel();
    const who = entrants[now().pair[side]];
    if (!player) {
      const host = el('div', 'player');
      video.replaceChildren(host, el('p', 'now'));
      video.hidden = false;
      pair.classList.add('has-video');
      player = createPlayer(host);
    }
    const title = el('b', '', who.kind === 'song' ? who.title : who.song.t);
    video.querySelector('.now').replaceChildren('Playing ', title, ` · ${who.kind === 'song' ? who.by : who.title}`);
    player.play(who.video);
    requestAnimationFrame(() => {
      const r = video.getBoundingClientRect(), top = Math.max(0, document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0);
      if (r.top < top || r.bottom > innerHeight) video.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'auto' : 'smooth' });
    });
  }

  // ---------- a new cup ----------
  function start(kind, size) {
    clearNote();
    peek = false;
    store.open({ kind, cup: createCup(deck.draw(kind, size)), friend: null });
    load();
    if (location.hash.length > 5) history.replaceState(null, '', '#cup');
    render({ enter: true });
    announce('New cup. ');
    whenPhotos();
  }
  function renderChips() {
    const { kind, cup } = game(), size = cup.entrants.length;
    const chip = (text, on, act) => {
      const node = button('chip-btn', text, () => { if (!on) { const at = [...chips.querySelectorAll('button')].indexOf(node); act(); chips.querySelectorAll('button')[at].focus({ preventScroll: true }); } });
      node.setAttribute('aria-pressed', String(on));
      return node;
    };
    const group = (label, ...items) => {
      const node = el('div', 'cup-chips', ...items);
      node.setAttribute('role', 'group');
      node.setAttribute('aria-label', label);
      return node;
    };
    chips.replaceChildren(
      group('Cup size', el('span', '', 'Cup of'), ...SIZE_CHOICES.map((n) => chip(String(n), n === size, () => start(kind, n)))),
      group('Cup of what', ...['song', 'artist'].map((k) => chip(deck.label(k), k === kind, () => start(k, size)))),
    );
  }
  function renderTree() {
    const { cup } = game();
    tree.replaceChildren(tree.firstElementChild, drawBracket(cup, entrants));
  }
  tree.addEventListener('toggle', () => { if (tree.open) renderTree(); });

  // ---------- messages above the match ----------
  function clearNote() { note.replaceChildren(); }
  function tell(text, ...actions) { note.replaceChildren(el('p', '', text), ...actions); }
  function offerBack(waiting) {
    const { cup } = waiting;
    tell(`Your last cup is still open, at match ${cup.picks.length + 1} of ${matchCount(cup)}.`, button('ghost', 'Go on with it', () => {
      clearNote();
      store.open(waiting);
      load();
      render({ enter: true });
      announce();
      sides[0].sleeve.focus({ preventScroll: true });
      whenPhotos();
    }));
  }

  /** Artist photos load after the game. A cup that is faster than they are gets them when they are there. */
  let photoTimer = null;
  function whenPhotos(tries = 20) {
    clearTimeout(photoTimer);
    if (game().kind !== 'artist' || !deck.waitsForPhotos() || !tries) return;
    photoTimer = setTimeout(() => {
      if (deck.waitsForPhotos()) { whenPhotos(tries - 1); return; }
      load();
      if (!busy && !disc.rolling && !player) render();
    }, 250);
  }

  // ---------- links ----------
  /** A link in the address: the cup it names, or a sentence that says why not. */
  function openLink(payload) {
    const link = decodeCup(payload);
    const refuse = (reason) => { history.replaceState(null, '', '#cup'); return reason; };
    if (!link.ok) return refuse(link.reason);
    if (!link.cup.entrants.some((code) => deck.has(link.kind, code))) {
      return refuse(`None of these ${deck.plural(link.kind)} are in the ${config.label} deck. The link may be for another genre.`);
    }
    const mine = store.find(link);
    const own = mine && encodeCup(mine.kind, mine.cup) === payload;
    const friend = !own && isDone(link.cup) ? link.cup : mine?.friend ?? null;
    store.open({ kind: link.kind, cup: mine?.cup ?? createCup(link.cup.entrants), friend });
    return null;
  }

  return {
    resume(payload) {
      const showing = game() && entrants.length ? keyOf(game()) + game().cup.picks.length + !!game().friend : '';
      let problem = null;
      if (payload) { peek = false; problem = openLink(payload); }
      if (!game()) store.open({ kind: 'song', cup: createCup(deck.draw('song', 16)), friend: null });
      const { cup, friend } = game();
      const same = showing === keyOf(game()) + cup.picks.length + !!friend;
      if (!same) {
        load();
        clearNote();
        if (problem) tell(problem);
        else if (friend && !isDone(cup)) {
          tell(cup.picks.length ? 'A friend’s cup. Go on, then see where you agree.' : 'A friend sent you this cup. Choose for yourself, then see where you agree.',
            button('ghost', 'Just show their result', () => { clearNote(); peek = true; render({ focus: true }); }));
        }
        render({ enter: !isDone(cup) });
        announce();
      } else if (problem) tell(problem);
      if (!payload || isDone(cup)) share();
      whenPhotos();
    },
    /** Off screen. An answer on screen is finished at once; a wheel that turns is called off, nothing is chosen. */
    stop() {
      if (busy) { clearTimeout(busy); finishAnswer(); }
      if (disc.rolling) { disc.cancel(); render(); }
      clearTimeout(photoTimer);
      player?.pause();
      result.stop();
    },
  };
}
