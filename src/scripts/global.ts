import { detectPlatform } from '../lib/platform';
import { plain } from '../lib/format';
import { startDecks } from './deck';

startDecks();

// Download buttons lead straight to the file for the visitor's system.
const mine = detectPlatform();
for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-get]')) {
  const file = mine && JSON.parse(a.dataset.get!)[mine];
  if (!file) continue;
  a.href = file.url;
  if (!file.page) a.dataset.platform = mine;
  if (a.title) a.title = file.label;
  const label = a.querySelector('[data-get-label]');
  if (label) label.textContent = file.label;
  const size = a.querySelector('[data-get-size]');
  if (size) size.textContent = file.size;
}

// After the first download for a system, explain the warning it is about to show.
const guide = (platform?: string) => document.querySelector<HTMLDialogElement>(`[data-guide="${platform}"]`);
document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const opener = target.closest<HTMLElement>('[data-guide-open]');
  if (opener) return guide(opener.dataset.guideOpen)?.showModal();

  const link = target.closest<HTMLAnchorElement>('a[data-platform]');
  if (link && /\.(exe|msi|apk)$/i.test(link.href)) {
    const key = `guide-${link.dataset.platform}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {}
    guide(link.dataset.platform)?.showModal();
  }

  const app = target.closest<HTMLElement>('[data-slug]');
  if (app && target.closest('a:not(.dev)')) {
    try {
      sessionStorage.setItem('last-app', app.dataset.slug!);
    } catch {}
    const icon = app.querySelector<HTMLElement>('.card-icon, .pick-icon, .slide.on .fan-icon');
    if (icon && !document.querySelector('[data-app-icon]')) {
      icon.style.viewTransitionName = 'app-icon';
      setTimeout(() => (icon.style.viewTransitionName = ''), 1500);
    }
  }
});

// "New" and "Updated" count from today, so they are decided here and not when the site is built.
const MONTH = 30 * 24 * 60 * 60 * 1000;
const recent = (day?: string) => Date.now() - Date.parse(day ?? '') < MONTH;
for (const card of document.querySelectorAll<HTMLElement>('[data-card]')) {
  const badge = card.querySelector<HTMLElement>('[data-badge]')!;
  const text = recent(card.dataset.first) ? badge.dataset.new : recent(card.dataset.last) ? badge.dataset.updated : '';
  badge.textContent = text ?? '';
  badge.hidden = !text;
}

// Clicking the backdrop closes a dialog.
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
}

// Search over the whole site.
const palette = document.querySelector<HTMLDialogElement>('[data-palette]')!;
const input = palette.querySelector<HTMLInputElement>('[data-palette-input]')!;
const empty = palette.querySelector<HTMLElement>('[data-palette-empty]')!;
const options: readonly HTMLAnchorElement[] = [...palette.querySelectorAll<HTMLAnchorElement>('[role="option"]')];
let shown = [...options];

function choose(option?: HTMLAnchorElement) {
  for (const o of options) o.setAttribute('aria-selected', String(o === option));
  if (option) {
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
}
function search() {
  const words = plain(input.value).split(/\s+/).filter(Boolean);
  shown = options.filter((o) => (o.hidden = !words.every((w) => o.dataset.find!.includes(w)), !o.hidden));
  // Apps whose name starts with what was typed come first.
  const named = (o: HTMLElement) => Number(plain(o.textContent!).trim().startsWith(words[0] ?? ''));
  shown.sort((a, b) => named(b) - named(a));
  empty.before(...options.filter((o) => o.hidden), ...shown);
  empty.hidden = shown.length > 0;
  choose(shown[0]);
}
function openPalette() {
  input.value = '';
  search();
  palette.showModal();
}

if (/mac|iphone|ipad/i.test(navigator.userAgent)) document.querySelector('[data-shortcut]')!.textContent = '⌘ K';
document.querySelector('[data-palette-open]')!.addEventListener('click', openPalette);
palette.querySelector('[data-palette-close]')!.addEventListener('click', () => palette.close());
input.addEventListener('input', search);
palette.addEventListener('pointermove', (e) => {
  const option = (e.target as HTMLElement).closest<HTMLAnchorElement>('[role="option"]');
  if (option && option.getAttribute('aria-selected') !== 'true') choose(option);
});
input.addEventListener('keydown', (e) => {
  const at = shown.findIndex((o) => o.getAttribute('aria-selected') === 'true');
  if (e.key === 'ArrowDown') choose(shown[(at + 1) % shown.length]);
  else if (e.key === 'ArrowUp') choose(shown[(at - 1 + shown.length) % shown.length]);
  else if (e.key === 'Enter') shown[at]?.click();
  else return;
  e.preventDefault();
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (palette.open) palette.close();
    else openPalette();
  }
});
