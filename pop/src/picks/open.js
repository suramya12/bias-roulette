// The two sheets of the wheel load with their styles when a visitor asks for them, so that the first spin pays nothing.
import { loadStyles } from '../styles.js';
import { showToast } from '../../../src/toast.js';

let styles = null;
async function load(module) {
  styles ??= loadStyles(new URL('./picks.css', import.meta.url).href).catch((error) => { styles = null; throw error; });
  try { return (await Promise.all([module(), styles]))[0]; } catch (error) {
    console.warn('Could not load a sheet of the wheel.', error);
    showToast('This did not load. Check the connection, then press again.');
    return null;
  }
}

/** Which artists the dial has. onTogether(): the visitor wants to decide with friends. */
export async function openWheel(context, options) { (await load(() => import('./sheet.js')))?.openWheel(context, options); }
/** Everybody names something. options: see together.js. */
export async function openTogether(context, options) { (await load(() => import('./together.js')))?.openTogether(context, options); }
