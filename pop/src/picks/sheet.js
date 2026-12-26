// Who is on the dial: everybody, or the artists the visitor marked. Every press counts at once; the page behind follows.
import { button, el } from '../cards.js';
import { createNameList } from '../name-list.js';
import { bare, initial } from '../type.js';
import { createSearch } from './search.js';

let sheet = null;
export function openWheel(context, options) { (sheet ??= build(context))(options); }

function build({ config, wheel }) {
  const { noun } = config, many = `${noun}s`, title = el('h2', '', 'On the wheel');
  title.id = 'wheelSheetTitle';
  const node = el('dialog', 'sheet wheel-sheet');
  node.setAttribute('aria-labelledby', title.id);
  const option = (type, name, value, words, pick) => {
    const input = Object.assign(el('input'), { type, name, value }), text = el('span');
    input.addEventListener('change', () => pick(input));
    return { input, text, row: el('label', `opt ${type}`, input, el('b', '', words), text) };
  };
  const all = option('radio', 'wheel', 'all', `All ${many}`, () => wheel.use({ on: 'all' })), mine = option('radio', 'wheel', 'mine', 'My wheel', () => wheel.use({ on: 'mine' }));
  const left = option('checkbox', 'left', 'on', 'Unfinished only', (input) => { wheel.use({ left: input.checked }); count(); });
  let together = null;
  const start = button('text-btn', 'Decide together', () => { node.close(); together(); });
  const search = Object.assign(el('input', 'pick-search'), { type: 'search', placeholder: `Search ${many}`, autocomplete: 'off', spellcheck: false });
  search.setAttribute('aria-label', `Search ${many}`);
  const none = el('p', 'pick-none'), box = el('div', 'wheel-names');
  none.setAttribute('role', 'status');
  node.append(
    el('div', 'sheet-head', title, button('text-btn', 'Close', () => node.close())),
    el('fieldset', '', el('legend', 'sr-only', 'Who is on the wheel'), all.row, mine.row, left.row),
    el('section', 'wheel-together', start, el('p', '', `With friends round one phone: each picks a song or ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}.`)),
    el('section', '', el('h3', '', `Press the ${many} you want on your wheel`), search, none, box));
  node.addEventListener('click', ({ target }) => { if (target === node) node.close(); });
  document.body.append(node);

  const find = createSearch({ artists: wheel.all, songs: [] });
  const names = createNameList(box, node, ({ artist }, pressed) => {
    const on = !wheel.has(artist.name);
    wheel.mark(artist.name, on);
    if (on && wheel.on !== 'mine') wheel.use({ on: 'mine' }); // who marks somebody here wants to spin them
    pressed.setAttribute('aria-pressed', String(on));
  });
  /** The marked ones first. They stay where they are while names are pressed: nothing jumps away under a finger. */
  function list() {
    const query = search.value.trim(), item = (under) => (artist) => ({ artist, text: bare(artist.name), on: wheel.has(artist.name), under: under ?? initial(artist.name) });
    const own = query ? [] : wheel.mine(), rest = query ? find(query, Infinity).artists : wheel.all.filter((artist) => !own.includes(artist));
    none.hidden = !query || rest.length > 0;
    none.textContent = none.hidden ? '' : `Nobody here is called “${query}”.`;
    if (noun === 'title') none.textContent = none.textContent.replace('Nobody', 'Nothing');
    names([...own.map(item('Yours')), ...rest.map(item(query ? 'Found' : null))]);
  }
  /** Who is finished may depend on songs that are not here yet. Until they come no number is told. */
  let lost = false;
  function count() {
    lost = false;
    if (wheel.doubt) wheel.settle().catch(() => { lost = true; }).then(() => { if (node.open) draw(); });
  }
  /** How many the dial has with this wheel, and what that means. Without the finished ones, when they are left out. */
  function chance(on, whole) {
    if (wheel.doubt) return `${whole} ${whole === 1 ? noun : many}, without the finished ones.`;
    const n = wheel.pool(on).length, count = n === whole ? n : `${n || 'None'} of ${whole}`;
    return !n ? `${count} left to spin.` : n === 1 ? `${count} ${whole === 1 ? noun : many}. The dial goes straight to ${noun === 'title' ? 'its' : 'their'} songs.` : `${count} ${many}, each with the same chance.`;
  }
  function draw() {
    const marked = wheel.mine().length;
    all.input.checked = wheel.on === 'all';
    mine.input.checked = wheel.on === 'mine';
    left.input.checked = wheel.left;
    all.text.textContent = chance('all', wheel.all.length);
    mine.text.textContent = marked ? chance('mine', marked) : 'Empty so far. Press names below.';
    left.text.textContent = wheel.doubt && lost ? 'The songs did not load. Check the connection, then tick this again.' : `Leaves out ${many} of whom you have won everything.`.replace('titles of whom', 'titles of which');
  }
  wheel.onChange(() => { if (node.open) draw(); });
  let timer = 0;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(list, 120); });
  node.addEventListener('keydown', (event) => { if (event.key === 'Escape' && event.target === search && search.value) { event.preventDefault(); search.value = ''; list(); } });
  return ({ onTogether }) => {
    together = onTogether;
    search.value = '';
    draw();
    count();
    node.showModal();
    node.scrollTop = 0;
    list();
  };
}
