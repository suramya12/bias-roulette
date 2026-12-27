// The photographer's name as the game shows it. Wikimedia Commons gives the author of a photo as free text: often
// a web address, the name of the file it was cut from, a talk page or emoji. The licences ask for the name.
const SITES = [
  [/^(?:www\.)?bollywoodhungama\.com$/, () => 'Bollywood Hungama'],
  [/^(?:www\.|m\.)?youtube\.com$/, (path) => (path.startsWith('@') ? `${path.split(/[/?]/)[0]} on YouTube` : 'a video on YouTube')],
  [/^(?:www\.)?flickr\.com$/, (path) => (/^(?:people|photos)\/([^/@?]+)/.exec(path)?.[1] ?? 'a photo on Flickr')],
];

function site(address) {
  const [, host, path = ''] = /^https?:\/\/([^/\s]+)\/?(.*)$/.exec(address) ?? [];
  if (!host) return address;
  const known = SITES.find(([test]) => test.test(host));
  return known ? known[1](path) : host.replace(/^www\./, '');
}

export function photoAuthor(raw) {
  let text = String(raw ?? '').replace(/(?![©®™])[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/gu, ' ').replace(/\s+/g, ' ').trim();
  // "Crop/edit: User:Ann Original: Ben" and "Old photo.jpg: Ben derivative work: Ann (talk)" both mean that Ann edited Ben's photo.
  const turned = /^crop\s*\/\s*edit:\s*(.+?)\s+original:\s*(.+)$/i.exec(text);
  if (turned) text = `${turned[2]} derivative work: ${turned[1]}`;
  text = text.replace(/^(?:File:)?[^:/]+\.(?:jpe?g|png|webp|tiff?):\s*/i, '').replace(/\s*\((?:talk|archived link)\)/gi, '').replace(/\bUser:/g, '')
    .replace(/\s*(?:→\s*)?derivative work:\s*/i, ', edited by ');
  // "https://…/channel/… (The Name)" is the name. An address beside a name only repeats it.
  const named = /^https?:\/\/(?:www\.)?youtube\.com\/\S+\s+\((.+)\)$/.exec(text);
  if (named) text = `${named[1]} on YouTube`;
  text = text.replace(/\s*\(https?:\/\/[^\s)]+\)/g, '').replace(/https?:\/\/\S*flickr\.com\/people\/\S*@\S*\s+(?=\S)/g, '')
    .replace(/https?:\/\/\S+/g, site).replace(/flickr\.?\/?com\/(?:photos|people)\/([^\s,/]+)/g, '$1');
  text = text.replace(/^(unknown(?: author)?)(?:\s*unknown(?: author)?)*$/i, 'Unknown author').replace(/\s+,/g, ',').trim();
  return text || 'Unknown author';
}
