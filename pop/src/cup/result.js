// A finished cup: the champion, the way to the title, the final four, the link and the picture to send,
// and, when a friend's choices came with the cup, where the two of you agree.
import { reduced } from '../cards.js';
import { compare, ranking, result as resultOf, roundName } from './rules.js';
import { encodeCup, linkTo } from './link.js';
import { matchList } from './sheet.js';
import { heroLayout } from './layout.js';
import { EASE, button, card, creditOf, el, fill, setPlay, setSizes, slide, spoken, writeLines } from './parts.js';
import { fitName } from '../type.js';

/**
 * Tell the page which songs a finished cup had, best first: event "bias:songs", detail { ids }.
 * It bubbles from an empty element of the result, and a listener may add its own controls there.
 */
export function announceSongs(host, ids) {
  host.dispatchEvent(new CustomEvent('bias:songs', { bubbles: true, detail: { ids } }));
}

/** onUndo, onPlay (a friend's cup, now by yourself), onSheet: the sheet with the bracket. onBack: go on with the cup that waits. onWatch(on): a video is there, or gone. */
export function createResult({ section, context, deck, onUndo, onPlay, onSheet, onBack, onWatch }) {
  const { config, createPlayer } = context;
  const node = el('div', 'cup-result');
  node.hidden = true;
  let player = null, shown = null;

  const block = (title, ...children) => el('section', 'cup-block', el('h3', '', title), ...children);
  const cards = (list) => el('ol', 'cup-cards', ...list.map(([who, words]) => el('li', '', ...(words ? [el('small', 'cup-whose', words)] : []), card(who))));

  function clear() {
    player?.destroy();
    player = null;
    shown = null;
    node.replaceChildren();
  }

  /** The line over the champion. A cup of yesterday is still there today: then it says of which day, and leaves the days in a row to today's. */
  function lineOver(peek, today) {
    if (peek) return 'Your friend’s champion';
    if (!today) return `Your ${config.label} champion`;
    return today.now ? ['Today’s champion', today.row].filter(Boolean).join('. ') : `Champion of ${today.day}`;
  }

  /** today: { day, now, row } when this is the cup of a day (today.js). */
  function render({ kind, cup, by, friend, entrants, peek, waiting, today }) {
    clear();
    const end = resultOf(cup), champion = entrants[end.champion], people = deck.people(kind) && !champion.gone;
    const name = el('span', 'cup-large'), over = el('small', 'cup-over', lineOver(peek, today)), title = el('h2', '', over, ' ', name);
    title.tabIndex = -1;
    const said = el('p', 'cup-said');
    said.setAttribute('role', 'status');
    const box = el('div', 'cup-pic'), screen = el('div', 'cup-screen', box), actions = el('div', 'pairs cup-actions');
    shown = { over, title, name, said, screen, box, peek, kind, cup, by, entrants, champion, end, people, today, compared: !!friend };

    const play = champion.video ? button('text-btn cup-play', '', () => watch(champion)) : null;
    if (play) setPlay(play, false, champion);
    shown.play = play;
    actions.append(...(peek ? [button('text-btn pull', 'Play it yourself', onPlay)] : sending(friend)), ...(play ? [play] : []));
    const verdict = friend ? el('p', 'cup-agree', agreeIn(compared(cup, friend, entrants), entrants[resultOf(friend).champion])) : null;
    const hero = el('div', 'cup-hero', screen, el('div', 'cup-words', title, champion.by ? el('p', 'cup-by', champion.by) : null, verdict, actions, shown.field ?? null, said, people ? creditOf(champion) : null));

    const path = el('ol', 'cup-path', ...end.path.map(({ size: left, beat }) => el('li', '', el('span', '', roundName(left)), el('span', 'cup-beat', 'beat ', el('b', '', entrants[beat].name)))));
    const songs = el('div', 'cup-songs');
    node.append(hero,
      ...(friend ? agreement({ cup, friend, entrants }) : []),
      el('div', 'cup-columns', block('The path to the top', path), block('The final four', cards(four().map((who) => [who])))),
      songs, el('div', 'pairs cup-after', button('text-btn', 'Bracket', onSheet), ...(peek ? [] : [button('text-btn cup-undo-final', 'Undo the final', onUndo)]), ...(waiting ? [button('text-btn cup-back', 'Go on with the last cup', onBack)] : [])));
    if (!peek && kind === 'song') announceSongs(songs, ranking(cup).map((slot) => entrants[slot]).filter((who) => !who.gone).map((who) => who.id));
    shown.about = `Play the same ${cup.entrants.length} ${deck.plural(kind)} and see where we agree.`;
    lay();
  }
  const four = () => (shown ? [shown.end.champion, shown.end.runnerUp, ...shown.end.semis].map((slot) => shown.entrants[slot]) : []);

  /** Sizes from the window alone, like the match (layout.js). */
  function lay() {
    const area = context.desk(section).area;
    if (!shown || !area) return;
    const { champion, people, compared: both, name, box, peek } = shown, tight = area.tight || area.short;
    // What stands with the name: the line above it, who it is by, the buttons and what they say.
    const below = (tight ? 122 : 160) + (peek ? 0 : 44) + (champion.by ? (tight ? 24 : 32) : 0) + (both ? (tight ? 48 : 64) : 0) + (people && !area.side ? 24 : 0);
    const at = heroLayout(area, { people: people && !player, below, film: !!player });
    setSizes(node, { hw: at.w, hh: at.h, hx: at.x ?? 0 });
    node.classList.toggle('beside', at.beside);
    writeLines(name, fitName(champion.name, at.name));
    fill(box, champion, at);
  }

  // ---------- link and picture ----------
  function sending(friend) {
    const { kind, cup, by, today } = shown;
    const url = linkTo(encodeCup(kind, cup, by), { page: location, published: document.querySelector('meta[property="og:url"]')?.content });
    const field = Object.assign(el('input', 'cup-link'), { type: 'text', readOnly: true, value: url });
    field.setAttribute('aria-label', 'Link to this cup');
    field.addEventListener('focus', () => field.select());
    shown.field = field;
    // Today's cup is still to be played by whoever reads this, so it names no song. A champion who left the deck has no name.
    const text = () => `${today ? `Bias Roulette, ${config.label} cup of ${today.day}. ` : shown.champion.gone ? '' : `My ${config.label} champion: ${spoken(shown.champion)}. `}${shown.about}`;
    const copy = async () => {
      try { await navigator.clipboard.writeText(today ? `${text()}\n${url}` : url); tell(`${today ? 'Text and link' : 'Link'} copied. Your friend plays the same cup and sees where you agree.`); } catch { field.focus(); tell('Copy the marked link.'); }
    };
    const send = button('text-btn pull', friend ? 'Send yours back' : 'Send to a friend', async () => {
      if (!navigator.share) { copy(); return; }
      try { await navigator.share({ url, text: text() }); }
      catch (error) { if (error?.name !== 'AbortError') copy(); }
    });
    const save = button('text-btn cup-save', 'Save picture', async () => {
      if (save.getAttribute('aria-disabled') === 'true') return;
      save.setAttribute('aria-disabled', 'true');
      tell('Making the picture');
      try {
        const { savePicture } = await import('./image.js');
        tell(await savePicture({ ...shown, config, things: deck.plural(kind) }));
      } catch (error) {
        console.warn('Could not make the picture.', error);
        tell('The picture could not be made. The link still works.');
      }
      save.removeAttribute('aria-disabled');
    });
    // a picture of nobody is not one to keep
    return shown.champion.gone ? [send] : [send, save];
  }
  /** A short answer under the buttons. isNew: with the mark of something that was won. */
  function tell(text, isNew = false) {
    if (!shown) return;
    shown.said.classList.toggle('new', isNew);
    shown.said.textContent = text;
  }

  // ---------- the champion's video, in the place of the picture ----------
  function watch(who) {
    const { screen, box, play } = shown, on = !player, host = on ? el('div', 'player') : box;
    player?.destroy();
    player = null;
    screen.replaceChildren(host);
    setPlay(play, on, who);
    node.classList.toggle('has-video', on);
    if (on) player = createPlayer(host);
    // the size first, then the video
    lay();
    if (on) { section.scrollTop = 0; player.play(who.video); }
    onWatch(on);
  }

  // ---------- you and your friend ----------
  const compared = (cup, friend, entrants) => compare(cup, friend, (slot) => !entrants[slot].gone);
  /** The answer in one sentence, on the first screen. */
  const agreeIn = ({ same, of, champion }, theirs) => `${champion ? 'You and your friend have the same champion' : `Your friend’s champion is ${theirs.name}`}. You agree on ${same} of ${of} first picks.`;
  function agreement({ cup, friend, entrants }) {
    const { first, of, same, champion, four: common } = compared(cup, friend, entrants);
    const theirs = entrants[resultOf(friend).champion], yours = entrants[resultOf(cup).champion];
    const word = ({ mine, theirs: other }, side) => { const who = (mine === side) + 2 * (other === side); return who ? { word: ['You', 'Friend', 'Both'][who - 1] } : null; };
    const score = el('p', 'cup-score', el('b', '', `${same} of ${of}`), ` first picks are the same. You have ${common || 'none'} of the final four in common.`);
    return [el('div', 'cup-columns cup-both',
      block('You and your friend', score, cards(champion ? [[yours, 'Both of you']] : [[yours, 'You'], [theirs, 'Your friend']])),
      block('The first round', matchList(first, (slot) => entrants[slot].name, word, ({ counted }) => (counted ? null : 'Not counted: one of them is no longer in the deck'))))];
  }

  return {
    node, clear, render, lay, four,
    /** The page stayed open, and the day may be another one by now. */
    renew(today) { if (shown) shown.over.textContent = lineOver(shown.peek, today); },
    note: tell,
    focus() { shown?.title.focus({ preventScroll: true }); section.scrollTop = 0; },
    /** Right after the last choice, not when an old result is opened again: the picture grows from where it stood in the final. */
    celebrate(isNew, from) {
      if (!shown) return;
      if (isNew) tell('New in your collection', true);
      if (!from || reduced.matches || !from.width) return;
      const to = shown.box.getBoundingClientRect(), easing = EASE;
      shown.box.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transform: 'none' }], { duration: 420, easing });
      shown.title.animate(slide('translateY(16px)'), { duration: 300, delay: 120, easing, fill: 'backwards' });
    },
    stop() { player?.pause(); },
    get hasPlayer() { return !!player; },
  };
}
