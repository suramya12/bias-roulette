// The browser's storage for this site. With "block all site data" reading window.localStorage itself throws, before any
// getItem, so a parameter that is to have it as its default takes it from here.

/** -> localStorage, or null where the browser keeps nothing for this site. */
export function ownStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
