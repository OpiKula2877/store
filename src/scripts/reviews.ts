// Writing a review. It becomes an e-mail that its author sends. For a week their browser shows it as if it was
// on the website already, by then the real one is there.
import { formatDate } from '../lib/format';
import { checkReview, gmailLink, mailLink, writeMail, type Review } from '../lib/review';
import { SITE } from '../site';

interface Sent {
  slug: string;
  date: string;
  /** Until when it is shown. */
  until: number;
  review: Review;
}
const WEEK = 7 * 24 * 60 * 60 * 1000;
const SENT = 'store-reviews';
const NAME = 'store-review-name';

const part = document.querySelector<HTMLElement>('[data-reviews]')!;
const form = part.querySelector<HTMLFormElement>('[data-review-form]')!;
const list = part.querySelector<HTMLElement>('[data-list]')!;
const lang = part.dataset.lang!;
const app = { slug: part.closest<HTMLElement>('[data-slug]')!.dataset.slug!, name: part.dataset.app! };
const texts: Record<string, string> = JSON.parse(part.dataset.texts!);
const t = (key: string, n?: number) => texts[`review.${key}`].replace('{n}', String(n));

/* Storage can be turned off or full, and the form has to work even then. */
function load(): Sent[] {
  try {
    const all: Sent[] = JSON.parse(localStorage.getItem(SENT) ?? '[]');
    return all.filter((s) => s.until > Date.now() && !Object.keys(checkReview(s.review).problems).length);
  } catch {
    return [];
  }
}
function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/* What the reader sent */
let shown = 0;
let stars = 0;
function show({ review, date }: Sent) {
  const card = part.querySelector<HTMLTemplateElement>('[data-card]')!.content.firstElementChild!.cloneNode(true) as HTMLElement;
  card.dataset.review = review.id;
  card.querySelector('[data-name]')!.textContent = review.name;
  const time = card.querySelector('time')!;
  time.dateTime = date;
  time.textContent = formatDate(new Date(date), lang);
  const rating = card.querySelector<HTMLElement>('[data-stars]')!;
  if (review.stars) {
    light(rating, review.stars);
    rating.setAttribute('aria-label', t('stars', review.stars));
    shown++;
    stars += review.stars;
  } else rating.remove();
  const text = card.querySelector('[data-text]')!;
  if (review.text) text.textContent = review.text;
  else text.remove();
  for (const side of ['pros', 'cons'] as const) {
    const points = card.querySelector(`[data-${side}]`)!;
    points.append(...review[side].map((p) => Object.assign(document.createElement('li'), { textContent: p })));
    if (!review[side].length) points.remove();
  }
  if (!review.pros.length && !review.cons.length) card.querySelector('.points')!.remove();
  list.prepend(card);
  part.querySelector<HTMLElement>('[data-nobody]')!.hidden = true;
  return card;
}
const light = (box: HTMLElement, n: number) => box.querySelectorAll('svg').forEach((s, i) => s.classList.toggle('on', i < Math.round(n)));
function average() {
  const box = part.querySelector<HTMLElement>('[data-average]')!;
  const count = Number(box.dataset.count) + shown;
  if (!count) return;
  const value = (Number(box.dataset.sum) + stars) / count;
  box.hidden = false;
  box.querySelector('[data-average-number]')!.textContent = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value);
  box.querySelector('[data-average-count]')!.textContent = t('count', count);
  light(box.querySelector('[data-stars]')!, value);
}

// Those that are on the website by now don't have to be remembered.
const mine = load().filter((s) => s.slug !== app.slug || !list.querySelector(`[data-review="${s.review.id}"]`));
keep(SENT, JSON.stringify(mine));
for (const s of mine) if (s.slug === app.slug) show(s);
average();

/* The form */
const field = <T extends HTMLElement>(name: string) => form.elements.namedItem(name) as unknown as T;
const name = field<HTMLInputElement>('name');
const text = field<HTMLTextAreaElement>('text');
const none = form.querySelector<HTMLButtonElement>('[data-no-stars]')!;
const sent = form.querySelector<HTMLElement>('[data-sent]')!;
try {
  name.value = localStorage.getItem(NAME) ?? '';
} catch {}

const picked = () => form.querySelector<HTMLInputElement>('[name="stars"]:checked');
form.addEventListener('change', () => (none.hidden = !picked()));
none.addEventListener('click', () => {
  picked()!.checked = false;
  none.hidden = true;
  form.querySelector<HTMLInputElement>('[name="stars"]')!.focus();
});

const sides = [...form.querySelectorAll<HTMLElement>('[data-side]')];
for (const side of sides) {
  const points = side.querySelector<HTMLElement>('[data-points]')!;
  const add = side.querySelector<HTMLButtonElement>('[data-add]')!;
  const more = () => {
    if (points.childElementCount >= Number(side.dataset.max)) return;
    const point = side.querySelector('template')!.content.firstElementChild!.cloneNode(true) as HTMLElement;
    points.append(point);
    add.hidden = points.childElementCount >= Number(side.dataset.max);
    point.querySelector('input')!.focus();
  };
  add.addEventListener('click', more);
  points.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[data-remove]')) return;
    (e.target as HTMLElement).closest('.point')!.remove();
    add.hidden = false;
    add.focus();
  });
  // Enter goes on to the next one instead of sending the form.
  points.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || e.isComposing) return;
    e.preventDefault();
    if (e.target.value.trim()) more();
  });
}
const values = (side: string) => [...form.querySelectorAll<HTMLInputElement>(`[data-side="${side}"] input`)].map((i) => i.value);

function problem(key: string, message?: string) {
  const box = form.querySelector<HTMLElement>(`[data-field="${key}"]`)!;
  const note = box.querySelector<HTMLElement>('[data-problem]')!;
  note.hidden = !message;
  note.textContent = message ?? '';
  box.querySelector('input, textarea')!.toggleAttribute('aria-invalid', !!message);
}

name.addEventListener('input', () => problem('name'));
form.addEventListener('input', (e) => e.target !== name && problem('text'));

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  const { data, problems } = checkReview({ id, name: name.value, stars: picked()?.value, text: text.value, pros: values('pros'), cons: values('cons') });
  problem('name', problems.name && t('needName'));
  problem('text', problems.text && t('needText'));
  if (Object.keys(problems).length) return (problems.name ? name : text).focus();

  const mail = writeMail(app, data, t('mail'));
  const gmail = gmailLink(SITE.reviews, mail);
  const other = mailLink(SITE.reviews, mail);
  form.querySelector<HTMLAnchorElement>('[data-gmail]')!.href = gmail;
  form.querySelector<HTMLAnchorElement>('[data-mailto]')!.href = other;
  // The website of Gmail can't start a message on phones, but the app can.
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) location.href = other;
  else open(gmail, '_blank', 'noopener');

  const now: Sent = { slug: app.slug, date: new Date().toISOString(), until: Date.now() + WEEK, review: data };
  keep(SENT, JSON.stringify([...load(), now]));
  keep(NAME, data.name);
  show(now);
  average();
  form.reset();
  name.value = data.name;
  none.hidden = true;
  for (const side of sides) {
    side.querySelector('[data-points]')!.replaceChildren();
    side.querySelector<HTMLElement>('[data-add]')!.hidden = false;
  }
  sent.hidden = false;
});
