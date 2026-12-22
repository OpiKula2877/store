import { startFinder } from './finder';
import { setShown } from './shown';

const root = document.querySelector<HTMLElement>('[data-catalog]')!;
const grid = root.querySelector<HTMLElement>('[data-grid]')!;
const cards = [...grid.querySelectorAll<HTMLElement>('[data-card]')];
const filters = root.querySelector<HTMLElement>('[data-filters]')!;
const buttons = [...filters.querySelectorAll<HTMLButtonElement>('[data-group]')];
const sorts = [...root.querySelectorAll<HTMLButtonElement>('[data-sort]')];
const clear = root.querySelector<HTMLElement>('[data-clear]')!;
const none = root.querySelector<HTMLElement>('[data-none]')!;
const sheet = root.querySelector<HTMLDialogElement>('[data-filter-sheet]')!;

type Group = 'platform' | 'type' | 'genre' | 'feature' | 'collection' | 'developer';
const GROUPS: Group[] = ['platform', 'type', 'genre', 'feature', 'collection', 'developer'];
const picked = Object.fromEntries(GROUPS.map((g) => [g, new Set<string>()])) as Record<Group, Set<string>>;
let sort = 'last';

const countPicked = startFinder(filters.querySelector<HTMLElement>('[data-finder]')!);
const chips = root.querySelector<HTMLElement>('[data-picked]')!;

const values = new Map(cards.map((c) => [c, Object.fromEntries(GROUPS.map((g) => [g, c.dataset[g]!.split(' ')])) as Record<Group, string[]>]));

/** An app needs every picked feature, but only one of the picked systems, genres and so on. */
function fits(card: HTMLElement, group: Group, set: Set<string>) {
  if (!set.size) return true;
  const has = values.get(card)![group];
  return group === 'feature' ? [...set].every((v) => has.includes(v)) : has.some((v) => set.has(v));
}

const passing = () => cards.filter((c) => GROUPS.every((g) => fits(c, g, picked[g])));

/** What is picked, as buttons that take it away again. */
function showPicked() {
  chips.replaceChildren(
    ...buttons
      .filter((b) => picked[b.dataset.group as Group].has(b.dataset.value!))
      .map((b) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = b.dataset.label!;
        chip.ariaLabel = chips.dataset.remove!.replace('{name}', b.dataset.label!);
        chip.dataset.group = b.dataset.group;
        chip.dataset.value = b.dataset.value;
        return chip;
      }),
  );
  chips.hidden = !chips.childElementCount;
  countPicked((g) => picked[g as Group].size);
}

let latest: ViewTransition | undefined;
function apply(animate = true) {
  setShown(GROUPS.some((g) => picked[g].size) ? passing().map((c) => c.dataset.slug!) : []);
  const update = () => {
    const visible = passing();
    for (const c of cards) c.hidden = !visible.includes(c);
    grid.append(
      ...cards.toSorted((a, b) =>
        sort === 'name' ? a.dataset.name!.localeCompare(b.dataset.name!) : b.dataset[sort]!.localeCompare(a.dataset[sort]!),
      ),
    );
    none.hidden = visible.length > 0;
    clear.hidden = GROUPS.every((g) => !picked[g].size);
    showPicked();
    for (const b of buttons) {
      const group = b.dataset.group as Group;
      const value = b.dataset.value!;
      const on = picked[group].has(value);
      const others = cards.filter((c) => GROUPS.every((g) => (g === group && g !== 'feature') || fits(c, g, picked[g])));
      const count = others.filter((c) => values.get(c)![group].includes(value)).length;
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !count && !on;
      b.querySelector('[data-count]')!.textContent = String(count);
    }
    for (const s of sorts) s.setAttribute('aria-pressed', String(s.dataset.sort === sort));
  };
  if (!animate || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
  // Cards glide to their new places.
  cards.forEach((c) => (c.style.viewTransitionName = `card-${c.dataset.slug}`));
  document.documentElement.classList.add('sorting');
  const gliding = document.startViewTransition(update);
  latest = gliding;
  // Another click before this one ends skips it, which is fine.
  gliding.ready.catch(() => {});
  gliding.finished.finally(() => {
    if (latest !== gliding) return;
    cards.forEach((c) => (c.style.viewTransitionName = ''));
    document.documentElement.classList.remove('sorting');
  });
}

function remember() {
  const url = new URL(location.href);
  for (const g of GROUPS) {
    if (picked[g].size) url.searchParams.set(g, [...picked[g]].join(','));
    else url.searchParams.delete(g);
  }
  if (sort === 'last') url.searchParams.delete('sort');
  else url.searchParams.set('sort', sort);
  history.replaceState(history.state, '', url.href.replaceAll('%2C', ','));
}

function restore() {
  const params = new URLSearchParams(location.search);
  for (const g of GROUPS) {
    const known = buttons.filter((b) => b.dataset.group === g).map((b) => b.dataset.value!);
    picked[g] = new Set((params.get(g) ?? '').split(',').filter((v) => known.includes(v)));
  }
  const wanted = params.get('sort');
  if (sorts.some((s) => s.dataset.sort === wanted)) sort = wanted!;
}

function toggle(e: Event) {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-group]');
  if (!b) return;
  const set = picked[b.dataset.group as Group];
  if (!set.delete(b.dataset.value!)) set.add(b.dataset.value!);
  apply(!sheet.open);
  remember();
}
filters.addEventListener('click', toggle);
chips.addEventListener('click', toggle);
for (const s of sorts) {
  s.addEventListener('click', () => {
    sort = s.dataset.sort!;
    apply();
    remember();
  });
}
clear.addEventListener('click', () => {
  for (const g of GROUPS) picked[g].clear();
  apply();
  remember();
});

// On small screens the same filters move into a sheet at the bottom.
root.querySelector('[data-filter-open]')!.addEventListener('click', () => {
  sheet.querySelector('[data-filter-slot]')!.append(filters);
  sheet.showModal();
});
sheet.addEventListener('close', () => root.querySelector('[data-filter-home]')!.append(filters));
matchMedia('(min-width: 900px)').addEventListener('change', () => sheet.close());

restore();
apply(false);
