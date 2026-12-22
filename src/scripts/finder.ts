import { plain } from '../lib/format';

/** Chapters and search of a <Finder>. What picking an item does is up to the page. */
export function startFinder(finder: HTMLElement) {
  const search = finder.querySelector<HTMLInputElement>('[data-finder-search]')!;
  const panel = finder.querySelector<HTMLElement>('[data-finder-panel]')!;
  const chapters = [...finder.querySelectorAll<HTMLElement>('[data-chapter]')];
  const sections = [...finder.querySelectorAll<HTMLElement>('[data-section]')];
  const items = [...finder.querySelectorAll<HTMLElement>('[data-item]')];
  const subs = [...finder.querySelectorAll<HTMLElement>('[data-sub]')];
  const none = finder.querySelector<HTMLElement>('[data-finder-none]')!;
  let open = chapters[0].dataset.chapter!;

  function show() {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    const searching = words.length > 0;
    for (const item of items) item.hidden = !words.every((w) => item.dataset.find!.includes(w));
    for (const sub of subs) sub.hidden = !sub.querySelector('[data-item]:not([hidden])');
    for (const s of sections) {
      const found = !!s.querySelector('[data-sub]:not([hidden])');
      s.hidden = searching ? !found : s.dataset.section !== open;
      s.querySelector<HTMLElement>('[data-section-name]')!.hidden = !searching;
    }
    none.hidden = sections.some((s) => !s.hidden);
    for (const c of chapters) {
      if (!searching && c.dataset.chapter === open) c.setAttribute('aria-current', 'true');
      else c.removeAttribute('aria-current');
    }
    panel.scrollTop = 0;
  }

  for (const c of chapters) {
    c.addEventListener('click', () => {
      open = c.dataset.chapter!;
      search.value = '';
      show();
      c.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }
  search.addEventListener('input', show);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      // Enter picks the first thing found, and never sends the form around it.
      e.preventDefault();
      if (search.value.trim()) items.find((i) => !i.hidden && !(i as HTMLButtonElement).disabled)?.click();
    } else if (e.key === 'Escape' && search.value) {
      e.preventDefault();
      e.stopPropagation();
      search.value = '';
      show();
    }
  });

  /** Numbers next to the chapters: how many things are picked in each. */
  return function count(picked: (chapter: string) => number) {
    for (const c of chapters) {
      const badge = c.querySelector<HTMLElement>('[data-chapter-count]')!;
      const n = picked(c.dataset.chapter!);
      badge.textContent = String(n);
      badge.hidden = !n;
    }
  };
}
