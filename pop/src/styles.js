// Styles that only a part of the visitors needs: they load with that part.

/** -> when they count. Fails when they did not come; asked again, they are asked for again. */
export function loadStyles(href) {
  return new Promise((resolve, reject) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', () => { link.remove(); reject(new Error(`Could not load ${href}`)); }, { once: true });
    document.head.append(link);
  });
}
