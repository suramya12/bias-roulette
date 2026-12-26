export const IMAGE_HOSTS = Object.freeze(['i.ytimg.com', 'upload.wikimedia.org', 'thumb.wikimedia.org']);
export const CREDIT_HOSTS = Object.freeze(['commons.wikimedia.org', 'en.wikipedia.org', 'www.youtube.com']);

export function isVideoId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id);
}

export function videoThumbnail(id, size = 'hqdefault') {
  return isVideoId(id) ? `https://i.ytimg.com/vi/${id}/${size}.jpg` : null;
}

/** A photo on Wikimedia Commons in another width, in pixels. */
export function photoAt(img, width) {
  if (/\/thumb\//.test(img)) return img.replace(/\d+px-(?=[^/]*$)/, `${width}px-`);
  return img.replace(/^https:\/\/upload\.wikimedia\.org\/(.*)\/(\w\/\w\w)\/([^/]+)$/, `https://thumb.wikimedia.org/$1/thumb/$2/$3/${width}px-$3`);
}

export function safeUrl(value, hosts) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && hosts.includes(url.hostname)) return url.href;
  } catch { /* invalid URL */ }
  return null;
}

export function isCardArtPath(value) {
  return typeof value === 'string' && /^art\/(song|idol)\/[A-Za-z0-9._-]+\.webp$/.test(value);
}
