// Bias Cup as a mode (../modes.js has the interface). The game itself is in view.js and loads with its
// styles when a visitor opens the tab, so the other modes pay nothing for it.
import { button, el } from '../cards.js';
import { loadStyles } from '../styles.js';

let game = null;

export const cupMode = {
  id: 'cup',
  label: 'Cup', level: 'pair', hub: 'Can’t choose',
  markup: () => '<p class="cup-load" role="status" hidden></p>',
  mount(section, context) {
    let wanted = null, stopped = false, view = null;
    const load = async () => {
      try {
        const [{ createView }] = await Promise.all([import('./view.js'), loadStyles(new URL('./cup.css', import.meta.url).href)]);
        view = createView(section, context);
        if (!stopped) view.resume(wanted);
      } catch (error) {
        console.warn('Could not load the cup.', error);
        const notice = section.querySelector('.cup-load');
        if (!notice) return;
        notice.hidden = false;
        notice.classList.add('notice');
        const retry = button('text-btn', 'Retry');
        retry.addEventListener('click', load, { once: true });
        notice.replaceChildren(el('strong', '', 'The cup did not load.'), ' Check the connection, then ', retry);
      }
    };
    game = {
      resume(payload) { stopped = false; wanted = payload; view?.resume(payload); },
      stop() { stopped = true; view?.stop(); },
    };
    load();
  },
  resume(payload) { game.resume(payload); },
  stop() { game.stop(); },
};
