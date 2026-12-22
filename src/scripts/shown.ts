// The apps left by the catalogue's filters, for the stage and the phone picker.
type Listener = (slugs?: string[]) => void;
let shown: string[] | undefined;
const listeners: Listener[] = [];

/** With one app or none there is nothing to browse, so everything stays. */
export function setShown(slugs: string[]) {
  shown = slugs.length > 1 ? slugs : undefined;
  for (const f of listeners) f(shown);
}
/** Calls back with the filtered apps, or with nothing when all of them should be there. */
export function onShown(f: Listener) {
  listeners.push(f);
  if (shown) f(shown);
}
