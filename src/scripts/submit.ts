import { GENRES, PLATFORM_LABELS, type Platform } from '../data/taxonomy';
import { DATA_FILE, LIMITS, MARK, checkSubmission, slugOf, zipName, type Problem, type Submission } from '../lib/submission';
import { plain } from '../lib/format';
import { zip } from '../lib/zip';
import { SITE } from '../site';
import type { UiKey } from '../i18n/ui';
import { startFinder } from './finder';
import { makeIcon, makeShot } from './pictures';

const root = document.querySelector<HTMLElement>('[data-submit]')!;
const lang = document.documentElement.lang as 'en' | 'cs';
const texts: Record<string, string> = JSON.parse(root.dataset.texts!);
const t = (key: UiKey, vars: Record<string, string | number> = {}) => texts[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const $ = <T extends HTMLElement = HTMLElement>(selector: string, from: ParentNode = root) => from.querySelector<T>(selector)!;
const $$ = <T extends HTMLElement = HTMLElement>(selector: string, from: ParentNode = root) => [...from.querySelectorAll<T>(selector)];
const form = $<HTMLFormElement>('form[data-view]');

interface InStore {
  slug: string;
  name: string;
  versions: string[];
}
/** A picture that is in the store already, or a new one that gets an id when it's packed. */
interface Picture {
  url: string;
  id?: string;
  blob?: Blob;
}

let store: InStore[] = [];
let editing: InStore | undefined;
let icon: Picture | undefined;
let shots: Picture[] = [];
let ownColor = false;
const picked = { genres: new Set<string>(), features: new Set<string>() };
type Tags = keyof typeof picked;

const shared = async <T,>(path: string): Promise<T> => {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(path);
  return response.json();
};
const remember = (key: string, value?: string) => {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
};
const recall = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/* ---------- Which part of the page is shown ---------- */

function view(name: 'loading' | 'offline' | 'home' | 'form' | 'done') {
  for (const v of $$('[data-view]')) v.hidden = v.dataset.view !== name;
  $('[data-title]').textContent = name === 'done' ? t('add.done') : name === 'form' && editing ? t('add.titleEdit', { name: editing.name }) : t('add.title');
}

function address(app?: string) {
  const url = new URL(location.href);
  if (app === undefined) url.searchParams.delete('app');
  else url.searchParams.set('app', app);
  history.replaceState(history.state, '', url);
}

async function start() {
  view('loading');
  const wanted = new URLSearchParams(location.search).get('app');
  try {
    store = (await shared<{ apps: InStore[] }>('/data/apps.json')).apps;
  } catch {
    return view('offline');
  }
  const app = store.find((a) => a.slug === wanted);
  if (app || wanted === '') openForm(app);
  else home();
}

function home() {
  editing = undefined;
  which.value = '';
  closeList();
  address();
  view('home');
  scrollTo({ top: 0 });
}

/* ---------- Finding the app to update ---------- */

const which = $<HTMLInputElement>('[data-which] input');
const whichList = $('.which-list');
const whichOptions = $$<HTMLAnchorElement>('[role="option"]', whichList);
const whichClear = $('[data-which-clear]');
let active: HTMLAnchorElement | undefined;

function setActive(option?: HTMLAnchorElement) {
  active?.removeAttribute('aria-selected');
  active = option;
  active?.setAttribute('aria-selected', 'true');
  if (active) which.setAttribute('aria-activedescendant', active.id);
  else which.removeAttribute('aria-activedescendant');
}
function showList() {
  const words = plain(which.value).split(/\s+/).filter(Boolean);
  for (const o of whichOptions) o.hidden = !words.every((w) => o.dataset.find!.includes(w));
  const found = whichOptions.filter((o) => !o.hidden);
  $('[data-which-empty]').hidden = found.length > 0;
  whichClear.hidden = !which.value;
  whichList.hidden = false;
  whichList.scrollTop = 0;
  which.setAttribute('aria-expanded', 'true');
  setActive(words.length ? found[0] : undefined);
  whichList.scrollIntoView({ block: 'nearest' });
}
function closeList() {
  whichList.hidden = true;
  whichClear.hidden = !which.value;
  which.setAttribute('aria-expanded', 'false');
  setActive();
}
function choose(option: HTMLAnchorElement) {
  const app = store.find((a) => a.slug === option.dataset.slug);
  if (app) openForm(app);
}
which.addEventListener('focus', showList);
which.addEventListener('click', () => whichList.hidden && showList());
which.addEventListener('input', showList);
which.addEventListener('blur', closeList);
which.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (whichList.hidden) showList();
    const found = whichOptions.filter((o) => !o.hidden);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const from = active ? found.indexOf(active) : step > 0 ? -1 : 0;
    setActive(found.at((from + step) % found.length));
    active?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (active) choose(active);
  } else if (e.key === 'Escape') closeList();
});
// Keeps the cursor in the field, so the list stays open until the click arrives.
whichList.addEventListener('mousedown', (e) => e.preventDefault());
whichList.addEventListener('pointermove', (e) => {
  const option = (e.target as HTMLElement).closest<HTMLAnchorElement>('[role="option"]');
  if (option && option !== active) setActive(option);
});
whichList.addEventListener('click', (e) => {
  const option = (e.target as HTMLElement).closest<HTMLAnchorElement>('[role="option"]');
  if (!option || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  choose(option);
});
whichClear.addEventListener('mousedown', (e) => e.preventDefault());
whichClear.addEventListener('click', () => {
  which.value = '';
  which.focus();
  showList();
});

/* ---------- Form ---------- */

const inputs = $$<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-in]', form);
const input = (name: string) => inputs.find((i) => i.dataset.in === name)!;
const hasVersion = $<HTMLInputElement>('[data-has-version]');
const mine = $<HTMLInputElement>('[data-mine]');
const files = $('[data-files]');
const DRAFT = 'draft';

function addFile(file: { platform?: string; url?: string; sizeMB?: number | string } = {}) {
  const row = $<HTMLTemplateElement>('[data-file-row]').content.firstElementChild!.cloneNode(true) as HTMLElement;
  for (const el of $$<HTMLInputElement>('[data-file]', row)) el.value = String(file[el.dataset.file as keyof typeof file] ?? '');
  files.append(row);
  numberFiles();
  return row;
}
/** With a single file there is nothing to remove. */
function numberFiles() {
  const rows = [...files.children];
  for (const row of rows) $('[data-remove-file]', row).hidden = rows.length === 1;
  $('[data-add-file]').hidden = rows.length >= LIMITS.files;
}

function read(): Submission & { mine: boolean } {
  const value = (name: string) => input(name).value;
  const both = (name: string) => ({ en: value(`${name}.en`), cs: value(`${name}.cs`) });
  return {
    slug: editing?.slug,
    name: value('name'),
    type: value('type') as Submission['type'],
    color: value('color'),
    tagline: both('tagline'),
    about: both('about'),
    genres: [...picked.genres] as Submission['genres'],
    features: [...picked.features] as Submission['features'],
    repo: value('repo').trim(),
    icon: icon?.id ?? '',
    shots: shots.map((s) => s.id ?? ''),
    version:
      !editing || hasVersion.checked
        ? {
            version: value('version.version'),
            prerelease: (input('version.prerelease') as HTMLInputElement).checked,
            files: [...files.children].map((row) => {
              const of = (name: string) => $<HTMLInputElement>(`[data-file="${name}"]`, row).value.trim();
              return { platform: of('platform') as Platform, url: of('url'), sizeMB: (of('sizeMB').replace(',', '.') || undefined) as number | undefined };
            }),
            notes: both('version.notes'),
          }
        : undefined,
    message: value('message'),
    mine: mine.checked,
  };
}

/** Fills the form from an app in the store or from a saved draft. */
function fill(from: Partial<Submission>) {
  for (const el of inputs) {
    const value = el.dataset.in!.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], from);
    if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = value === true;
    else el.value = typeof value === 'string' ? value : el.type === 'color' ? '#7c86ff' : '';
  }
  for (const key of Object.keys(picked) as Tags[]) picked[key] = new Set(from[key]?.filter((v) => tagButtons.some((b) => b.dataset.group === key && b.dataset.value === v)));
  files.replaceChildren();
  for (const f of from.version?.files ?? []) addFile(f);
  if (!files.childElementCount) addFile();
}

async function openForm(app?: InStore) {
  clearProblems();
  icon = undefined;
  shots = [];
  mine.checked = false;
  ownColor = false;
  if (app) {
    view('loading');
    let full;
    try {
      full = await shared<Omit<Submission, 'icon' | 'shots' | 'version' | 'message'> & { icon: { keep: string; url: string }; shots: { keep: string; url: string }[]; latest: { files: { platform: Platform; url: string }[] } }>(
        `/data/apps/${app.slug}.json`,
      );
    } catch {
      return view('offline');
    }
    editing = app;
    ownColor = true;
    // The new version usually comes out for the same systems.
    const systems = [...new Set(full.latest.files.map((f) => f.platform))];
    fill({ ...full, icon: '', shots: [], message: '', version: { version: '', prerelease: false, notes: { en: '', cs: '' }, files: systems.map((platform) => ({ platform, url: '' })) } });
    icon = { url: full.icon.url, id: full.icon.keep };
    shots = full.shots.map((s) => ({ url: s.url, id: s.keep }));
  } else {
    editing = undefined;
    let draft = {};
    try {
      draft = JSON.parse(recall(DRAFT) ?? '{}');
    } catch {}
    fill(draft);
    ownColor = 'color' in draft && (draft as { color: string }).color !== '#7c86ff';
  }
  address(app?.slug ?? '');
  hasVersion.checked = !app;
  $('[data-with-version]').hidden = !app;
  showVersion();
  showIcon();
  showShots();
  showTags();
  preview();
  view('form');
  scrollTo({ top: 0 });
}

const showVersion = () => ($('[data-version-part]').hidden = !!editing && !hasVersion.checked);
hasVersion.addEventListener('change', showVersion);

form.addEventListener('input', (e) => {
  const el = e.target as HTMLElement;
  if (el.dataset.in === 'color') ownColor = true;
  for (let field = el.closest<HTMLElement>('[data-field]'); field; field = field.parentElement!.closest<HTMLElement>('[data-field]')) setProblem(field);
  preview();
  save();
});
function save() {
  if (!editing) remember(DRAFT, JSON.stringify({ ...read(), icon: undefined, shots: undefined, mine: undefined }));
}

$('[data-add-file]').addEventListener('click', () => $('select', addFile()).focus());
files.addEventListener('click', (e) => {
  const button = (e.target as HTMLElement).closest('[data-remove-file]');
  if (!button) return;
  button.closest('.file')!.remove();
  numberFiles();
  $('select', files).focus();
  save();
});

/* Pictures */

function showIcon() {
  const img = $<HTMLImageElement>('[data-icon-shown]');
  img.hidden = !icon;
  if (icon) img.src = icon.url;
}
function showShots() {
  const template = $<HTMLTemplateElement>('[data-shot-row]').content.firstElementChild!;
  $('[data-shots]').replaceChildren(
    ...shots.map((shot, i) => {
      const li = template.cloneNode(true) as HTMLElement;
      $<HTMLImageElement>('img', li).src = shot.url;
      const [first, remove, last] = $$<HTMLButtonElement>('button', li);
      first.ariaLabel = t('add.earlier', { n: i + 1 });
      remove.ariaLabel = t('add.removeShot', { n: i + 1 });
      last.ariaLabel = t('add.later', { n: i + 1 });
      first.disabled = i === 0;
      last.disabled = i === shots.length - 1;
      li.dataset.at = String(i);
      return li;
    }),
  );
  $('[data-drop="shots"]').hidden = shots.length >= LIMITS.shots;
}
$('[data-shots]').addEventListener('click', (e) => {
  const button = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!button) return;
  const at = Number(button.closest<HTMLElement>('[data-at]')!.dataset.at);
  const [shot] = shots.splice(at, 1);
  let next = at;
  if (button.dataset.move) shots.splice((next = at + Number(button.dataset.move)), 0, shot);
  setProblem($('[data-field="shots"]'));
  showShots();
  preview();
  const rows = $$('[data-shots] li');
  const again = rows[Math.min(next, rows.length - 1)];
  const same = again && $<HTMLButtonElement>(button.dataset.move ? `[data-move="${button.dataset.move}"]` : '[data-remove-shot]', again);
  (same && !same.disabled ? same : again ? $('[data-remove-shot]', again) : $('[data-shot-files]')).focus();
});

async function takeIcon(file?: File) {
  if (!file) return;
  const field = $('[data-field="icon"]');
  setProblem(field);
  try {
    const made = await makeIcon(file);
    icon = { url: URL.createObjectURL(made.blob), blob: made.blob };
    if (!ownColor && made.color) input('color').value = made.color;
  } catch {
    return setProblem(field, 'badPicture');
  }
  showIcon();
  preview();
  save();
}
async function takeShots(list: File[]) {
  const field = $('[data-field="shots"]');
  setProblem(field, list.length > LIMITS.shots - shots.length ? 'tooMany' : undefined);
  for (const file of list.slice(0, LIMITS.shots - shots.length)) {
    try {
      const blob = await makeShot(file);
      shots.push({ url: URL.createObjectURL(blob), blob });
    } catch {
      setProblem(field, 'badPicture');
    }
  }
  showShots();
  preview();
}
const iconFile = $<HTMLInputElement>('[data-icon-file]');
const shotFiles = $<HTMLInputElement>('[data-shot-files]');
iconFile.addEventListener('change', () => takeIcon(iconFile.files?.[0]).then(() => (iconFile.value = '')));
shotFiles.addEventListener('change', () => takeShots([...shotFiles.files!]).then(() => (shotFiles.value = '')));
for (const drop of $$('[data-drop]')) {
  for (const type of ['dragenter', 'dragover']) {
    drop.addEventListener(type, (e) => {
      e.preventDefault();
      drop.classList.add('over');
    });
  }
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const list = [...(e.dataTransfer?.files ?? [])];
    if (drop.dataset.drop === 'icon') takeIcon(list[0]);
    else takeShots(list);
  });
}

/* Genres and tags */

const finder = $('[data-finder]');
const countTags = startFinder(finder);
const tagButtons = $$<HTMLButtonElement>('[data-item]', finder);
const tagChips = $('[data-tags-picked]');
function showTags() {
  for (const b of tagButtons) {
    const key = b.dataset.group as Tags;
    const on = picked[key].has(b.dataset.value!);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !on && picked[key].size >= LIMITS[key];
  }
  tagChips.replaceChildren(
    ...tagButtons
      .filter((b) => b.ariaPressed === 'true')
      .map((b) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = b.dataset.label!;
        chip.ariaLabel = t('filter.remove', { name: b.dataset.label! });
        chip.dataset.group = b.dataset.group;
        chip.dataset.value = b.dataset.value;
        return chip;
      }),
  );
  tagChips.hidden = !tagChips.childElementCount;
  countTags((c) => picked[c as Tags].size);
}
function toggleTag(e: Event) {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-group]');
  if (!b) return;
  const set = picked[b.dataset.group as Tags];
  if (!set.delete(b.dataset.value!)) set.add(b.dataset.value!);
  setProblem($('[data-field="genres"]'));
  showTags();
  preview();
  save();
}
finder.addEventListener('click', toggleTag);
tagChips.addEventListener('click', toggleTag);

/* Preview */

function preview() {
  const now = read();
  const card = $('[data-preview]');
  card.style.setProperty('--app', now.color);
  document.documentElement.style.setProperty('--room', now.color);
  $('[data-preview-name]').textContent = now.name.trim() || t('add.previewName');
  $('[data-preview-tagline]').textContent = now.tagline[lang].trim() || now.tagline.en.trim() || now.tagline.cs.trim() || t('add.previewTagline');
  const img = $<HTMLImageElement>('[data-preview-icon]');
  img.hidden = !icon;
  $('[data-preview-blank]').hidden = !!icon;
  if (icon) img.src = icon.url;
  const systems = [...new Set(now.version?.files.map((f) => f.platform).filter(Boolean))];
  $('[data-preview-tags]').replaceChildren(
    ...[...systems.map((p) => PLATFORM_LABELS[p]), ...now.genres.slice(0, 1).map((g) => GENRES[g])].map((label) => {
      const li = document.createElement('li');
      li.textContent = label[lang];
      return li;
    }),
  );
  const deck = $('[data-preview-deck]');
  const pictures = shots.length ? shots.slice(0, 3) : icon ? [icon] : [];
  if (deck.dataset.of === pictures.map((p) => p.url).join()) return;
  deck.dataset.of = pictures.map((p) => p.url).join();
  deck.replaceChildren(
    ...pictures.map((p, i) => {
      const panel = document.createElement('div');
      panel.className = 'panel';
      panel.style.setProperty('--k', String(i));
      const shot = document.createElement('img');
      shot.alt = '';
      shot.addEventListener('load', () => i === 0 && deck.classList.toggle('deck-tall', shots.length > 0 && shot.naturalHeight > shot.naturalWidth));
      shot.src = p.url;
      panel.append(shot);
      return panel;
    }),
  );
}

/* Problems */

const problemText = (problem: string) => texts[`problem.${problem}`] ?? t('problem.failed');
function setProblem(field: HTMLElement, problem?: Problem | string) {
  field.querySelector(':scope > .problem')?.remove();
  const control = field.querySelector<HTMLElement>('input:not([type="file"]), select, textarea');
  if (!problem) {
    control?.removeAttribute('aria-invalid');
    // Once everything marked is fixed, the line by the button has nothing to point at.
    const all = $('[data-send-problem]');
    if (all.textContent === t('add.fix') && !form.querySelector('[data-field] > .problem')) all.hidden = true;
    return;
  }
  const p = document.createElement('p');
  p.className = 'problem';
  p.textContent = problemText(problem);
  field.append(p);
  control?.setAttribute('aria-invalid', 'true');
}
function clearProblems() {
  for (const f of $$('[data-field]', form)) setProblem(f);
  $('[data-send-problem]').hidden = true;
}
function sendProblem(text: string) {
  const p = $('[data-send-problem]');
  p.textContent = text;
  p.hidden = false;
}
/** Marks every problem where it is, and goes to the first of them. */
function showProblems(problems: Record<string, string>) {
  let elsewhere = '';
  for (const [name, problem] of Object.entries(problems)) {
    const file = /^version\.files\.(\d+)\.(\w+)$/.exec(name);
    const field = file
      ? files.children[Number(file[1])]?.querySelector<HTMLElement>(`[data-field="${file[2]}"]`)
      : $(`[data-field="${name === 'features' ? 'genres' : name}"]`, form);
    if (field) setProblem(field, problem);
    else elsewhere = problemText(problem);
  }
  sendProblem(elsewhere || t('add.fix'));
  const first = form.querySelector<HTMLElement>('.field .problem')?.parentElement;
  if (!first) return;
  first.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  first.querySelector<HTMLElement>('input:not([type="file"]), select, textarea, button')?.focus({ preventScroll: true });
}

/* Handing over */

const send = $<HTMLButtonElement>('[data-send]');
const zipLink = $<HTMLAnchorElement>('[data-zip]');
let packing = false;
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (packing) return;
  clearProblems();
  const pictures = [...(icon ? [icon] : []), ...shots];
  for (const p of pictures) p.id ??= crypto.randomUUID();
  const { mine: agreed, ...now } = read();
  const { data, problems } = checkSubmission(now);
  const found: Record<string, string> = { ...problems };
  if (!editing && store.some((a) => a.slug === slugOf(data.name))) found.name ??= 'nameTaken';
  if (editing && data.version && editing.versions.includes(data.version.version)) found['version.version'] ??= 'versionTaken';
  if (!agreed) found.mine = 'mine';
  if (Object.keys(found).length) return showProblems(found);

  packing = true;
  send.setAttribute('aria-disabled', 'true');
  const label = send.textContent;
  send.textContent = t('add.sending');
  try {
    const packed = await Promise.all(pictures.filter((p) => p.blob).map(async (p) => ({ name: `${p.id}.${p.blob!.type.split('/')[1]}`, bytes: new Uint8Array(await p.blob!.arrayBuffer()) })));
    const file = zipName(editing?.slug ?? slugOf(data.name));
    if (zipLink.href) URL.revokeObjectURL(zipLink.href);
    zipLink.href = URL.createObjectURL(new Blob([zip([{ name: DATA_FILE, bytes: new TextEncoder().encode(JSON.stringify(data, null, 2)) }, ...packed])], { type: 'application/zip' }));
    zipLink.download = file;
    $('[data-zip-name]').textContent = file;
    $<HTMLAnchorElement>('[data-issue]').href = `https://github.com/${SITE.repo}/issues/new?${new URLSearchParams({
      title: t(editing ? 'add.issueUpdate' : 'add.issueNew', { name: data.name }),
      body: `${t('add.issueText', { owner: SITE.repo.split('/')[0] })}\n${MARK}\n\n<!-- ${t('add.issueDrop', { file })} -->\n\n`,
    })}`;
    view('done');
    scrollTo({ top: 0 });
    zipLink.click();
  } catch {
    sendProblem(t('problem.failed'));
  } finally {
    packing = false;
    send.removeAttribute('aria-disabled');
    send.textContent = label;
  }
});

/* Buttons around */

$('[data-retry]').addEventListener('click', start);
$('[data-new]').addEventListener('click', () => openForm());
$('[data-back]').addEventListener('click', home);
$('[data-edit]').addEventListener('click', () => view('form'));
$('[data-finish]').addEventListener('click', () => {
  if (!editing) remember(DRAFT);
  home();
});
start();
