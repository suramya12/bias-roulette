// A finished cup: the champion, the final four, the way to the title, the link and the picture to send,
// and, when a friend's choices came with the cup, where the two of you agree.
import { reduced } from '../cards.js';
import { confetti } from '../../../src/fx.js';
import { compare, ranking, result as resultOf, roundName } from './rules.js';
import { encodeCup, linkTo } from './link.js';
import { drawBracket } from './bracket.js';
import { ICONS, button, creditOf, el, icon, picture, record, sleeveFace, spoken } from './parts.js';

/**
 * Tell the page which songs a finished cup had, best first: event "bias:songs", detail { ids }.
 * It bubbles from an empty element of the result, and a listener may add its own controls there.
 */
export function announceSongs(host, ids) {
  host.dispatchEvent(new CustomEvent('bias:songs', { bubbles: true, detail: { ids } }));
}

export function createResult({ context, deck, onUndo, onFresh, onPlay }) {
  const { config, createPlayer } = context;
  const node = el('div', 'cup-result');
  node.hidden = true;
  let player = null, shown = null;

  const small = (who, caption, className = '') => el('li', className, el('span', 'cup-mini', ...sleeveFace(who, { small: true })), el('span', 'cup-caption', caption));
  const block = (title, ...children) => el('section', 'cup-block', el('h3', '', title), ...children);

  function clear() {
    player?.destroy();
    player = null;
    shown = null;
    node.replaceChildren();
  }

  function render({ kind, cup, by, friend, entrants, peek }) {
    clear();
    const end = resultOf(cup), champion = entrants[end.champion], size = cup.entrants.length, things = deck.plural(kind);
    const title = el('h2', '', el('small', '', peek ? 'Your friend’s champion' : `Your ${config.label} champion`), ' ', el('span', '', champion.title));
    title.tabIndex = -1;
    const said = el('p', 'cup-said');
    said.setAttribute('role', 'status');
    const actions = el('div', 'cup-actions'), video = el('div', 'cup-video');
    video.hidden = true;
    shown = { title, said, kind, cup, by, entrants, champion, end };

    const hero = el('div', 'cup-hero',
      el('div', `cup-winner${champion.photo ? ' square' : ''}`, el('div', 'cup-cover', record(), el('div', 'cup-sleeve', picture(champion))), creditOf(champion)),
      el('div', 'cup-words', title, champion.by ? el('p', 'cup-by', champion.by) : null, champion.detail ? el('p', 'cup-by', champion.detail) : null, friend ? verdict({ cup, friend, entrants }) : null, actions, said));

    if (peek) actions.append(button('pull', 'Play it yourself', onPlay));
    else actions.append(...sending(said, friend));
    if (champion.video) {
      const play = button('ghost', '', () => watch(champion, video));
      play.append(icon(ICONS.play), 'Play');
      play.setAttribute('aria-label', `Play ${spoken(champion)}`);
      actions.append(play);
    }

    const four = el('ol', 'cup-four',
      small(entrants[end.runnerUp], 'Lost the final'), ...end.semis.map((slot) => small(entrants[slot], 'Lost the semi-final')));
    const path = el('ol', 'cup-path', ...end.path.map(({ size: left, beat }) => el('li', '', el('span', '', roundName(left)), el('span', 'cup-beat', 'beat ', el('b', '', entrants[beat].title)))));
    const tree = el('details', 'chart-box cup-tree', el('summary', '', el('span', '', 'Bracket')));
    tree.addEventListener('toggle', () => { if (tree.open && tree.childElementCount === 1) tree.append(drawBracket(cup, entrants)); });
    const songs = el('div', 'cup-songs');
    node.append(hero, video,
      ...(friend ? [agreement({ kind, cup, friend, entrants })] : []),
      el('div', 'cup-columns', block('Also in the final four', four), block('The way to the top', path)),
      songs, tree);
    if (!peek) {
      const again = button('ghost', '', onFresh);
      again.append(icon(ICONS.fresh), 'New cup');
      const back = button('ghost', '', onUndo);
      back.append(icon(ICONS.undo), 'Undo the final');
      node.append(el('div', 'row-btns center cup-after', again, back));
      if (kind === 'song') announceSongs(songs, ranking(cup).map((slot) => entrants[slot]).filter((who) => !who.gone).map((who) => who.id));
    }
    shown.about = `Play the same ${size} ${things} and see where we agree.`;
  }

  // ---------- link and picture ----------
  function sending(said, friend) {
    const { kind, cup, by } = shown;
    const url = linkTo(encodeCup(kind, cup, by), { page: location, published: document.querySelector('meta[property="og:url"]')?.content });
    const field = Object.assign(el('input', 'cup-link'), { type: 'text', readOnly: true, value: url });
    field.setAttribute('aria-label', 'Link to this cup');
    field.addEventListener('focus', () => field.select());
    const copy = async () => {
      try { await navigator.clipboard.writeText(url); said.textContent = 'Link copied. Your friend plays the same cup and sees where you agree.'; }
      catch { field.focus(); field.select(); said.textContent = 'Copy the marked link.'; }
    };
    const send = button('pull', '', async () => {
      if (!navigator.share) { copy(); return; }
      try { await navigator.share({ url, text: `My ${config.label} champion: ${spoken(shown.champion)}. ${shown.about}` }); }
      catch (error) { if (error?.name !== 'AbortError') copy(); }
    });
    send.append(icon(ICONS.link), navigator.share ? (friend ? 'Send yours back' : 'Send to a friend') : 'Copy link');
    const save = button('ghost', '', async () => {
      save.setAttribute('aria-disabled', 'true');
      said.textContent = 'Making the picture…';
      try {
        const { savePicture } = await import('./image.js');
        said.textContent = await savePicture({ ...shown, url, config, things: deck.plural(kind) });
      } catch (error) {
        console.warn('Could not make the picture.', error);
        said.textContent = 'The picture could not be made. The link still works.';
      }
      save.removeAttribute('aria-disabled');
    });
    save.append(icon(ICONS.image), 'Save picture');
    return [field, send, save];
  }

  // ---------- the champion's video ----------
  function watch(who, video) {
    if (!player) {
      const host = el('div', 'player');
      video.replaceChildren(host, el('p', 'now'));
      video.hidden = false;
      player = createPlayer(host);
    }
    video.querySelector('.now').replaceChildren('Playing ', el('b', '', who.kind === 'song' ? who.title : who.song.t), ` · ${who.kind === 'song' ? who.by : who.title}`);
    player.play(who.video);
    requestAnimationFrame(() => video.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'auto' : 'smooth' }));
  }

  // ---------- you and your friend ----------
  const compared = (cup, friend, entrants) => compare(cup, friend, (slot) => !entrants[slot].gone);
  /** The answer in one sentence, on the first screen. */
  function verdict({ cup, friend, entrants }) {
    const { same, of, champion } = compared(cup, friend, entrants);
    return el('p', 'cup-agree', `${champion ? 'You and your friend have the same champion' : `Your friend’s champion is ${entrants[resultOf(friend).champion].title}`}. You agree on ${same} of ${of} first-round picks.`);
  }
  function agreement({ kind, cup, friend, entrants }) {
    const { first, of, same, champion, four } = compared(cup, friend, entrants);
    const theirs = entrants[resultOf(friend).champion], yours = entrants[resultOf(cup).champion];
    const tag = (match, side) => (match.mine === side && match.theirs === side ? 'Both' : match.mine === side ? 'You' : match.theirs === side ? 'Friend' : '');
    const cell = (match, side) => {
      const who = tag(match, side);
      return el('span', who ? `chosen ${who.toLowerCase()}` : '', el('span', '', entrants[match.pair[side]].title), who ? el('em', '', who) : null);
    };
    const rows = first.map((match) => {
      const li = el('li', match.mine === match.theirs ? 'same' : '', cell(match, 0), cell(match, 1));
      if (!match.counted) li.append(el('small', '', 'Not counted: one of them is no longer in the deck'));
      return li;
    });
    const score = el('div', 'cup-score', el('b', '', `${same} of ${of}`), el('span', '', 'first-round picks the same'));
    const more = four ? `You have ${four} of the final four in common.` : 'You have none of the final four in common.';
    return block('You and your friend',
      el('div', 'cup-two', el('ul', '', small(yours, 'Your champion'), small(theirs, 'Your friend’s champion')), score),
      el('p', 'cup-more', more),
      el('details', 'cup-firsts', el('summary', '', `The first round, ${kind === 'song' ? 'song by song' : 'one by one'}`), el('ol', '', ...rows)));
  }

  return {
    node, clear, render,
    focus() { shown?.title.focus({ preventScroll: true }); scrollTo({ top: 0, behavior: 'instant' }); },
    /** Right after the last choice, not when an old result is opened again. */
    celebrate(isNew) {
      if (!shown) return;
      if (isNew) shown.said.textContent = 'New in your collection.';
      if (reduced.matches || document.hidden || node.closest('[hidden]')) return;
      node.classList.add('fresh');
      setTimeout(() => node.classList.remove('fresh'), 1600);
      const layer = document.getElementById('fx'), box = node.querySelector('.cup-cover')?.getBoundingClientRect();
      if (layer && box) confetti(layer, box.left + box.width / 2, box.top + box.height * 0.45, getComputedStyle(node).getPropertyValue('--tint').trim(), 1.6);
    },
    stop() { player?.pause(); },
    get hasPlayer() { return !!player; },
  };
}
