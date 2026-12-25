/** Say which video a player element was just given. It bubbles: event.target is the player. */
export function announceVideo(host, id) {
  host.dispatchEvent(new CustomEvent('bias:video', { bubbles: true, detail: { id } }));
}
