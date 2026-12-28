// Reviews and comments. The website turns one into an e-mail that its author sends, the review app reads it back
// from the mailbox. Both use this file, so the rules and the shape of the e-mail are in one place.
import { manyLines, oneLine } from './text.ts';

export interface Review {
  /** Made up by the browser of the author, so that it can tell when the review is on the website. */
  id: string;
  name: string;
  /** Without stars it's a comment. */
  stars?: number;
  text: string;
  pros: string[];
  cons: string[];
}
export interface Published extends Review {
  date: string;
  reply?: { text: string; date: string };
}

/** With all of it full the link to Gmail still isn't too long. */
export const REVIEW = { name: 40, text: 1000, points: 5, point: 80, reply: 1000 };

export type ReviewProblem = 'missing' | 'tooLong' | 'tooMany' | 'badStars' | 'badId' | 'empty';

export function checkReview(input: unknown): { data: Review; problems: Partial<Record<keyof Review, ReviewProblem>> } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const problems: Partial<Record<keyof Review, ReviewProblem>> = {};
  const points = (key: 'pros' | 'cons') => {
    const list = (Array.isArray(raw[key]) ? raw[key] : []).map(oneLine).filter(Boolean);
    if (list.length > REVIEW.points) problems[key] = 'tooMany';
    if (list.some((p) => p.length > REVIEW.point)) problems[key] = 'tooLong';
    return list;
  };
  const stars = raw.stars === undefined || raw.stars === null || raw.stars === '' ? undefined : Number(raw.stars);
  const data: Review = { id: String(raw.id ?? ''), name: oneLine(raw.name), ...(stars === undefined ? {} : { stars }), text: manyLines(raw.text).replace(/\n{3,}/g, '\n\n'), pros: points('pros'), cons: points('cons') };
  if (!/^[0-9a-z]{8,40}$/.test(data.id)) problems.id = 'badId';
  if (!data.name) problems.name = 'missing';
  else if (data.name.length > REVIEW.name) problems.name = 'tooLong';
  if (stars !== undefined && ![1, 2, 3, 4, 5].includes(stars)) problems.stars = 'badStars';
  if (data.text.length > REVIEW.text) problems.text = 'tooLong';
  else if (!data.text && !data.pros.length && !data.cons.length && stars === undefined) problems.text = 'empty';
  return { data, problems };
}

/* ---------- The e-mail ---------- */

const START = '=== STORE REVIEW ===';
const END = '=== END ===';
/** The review app looks for these words in subjects. */
export const SUBJECT = 'Store review';

export function writeMail(app: { slug: string; name: string }, review: Review, please: string) {
  const lines = [
    please,
    '',
    START,
    `App: ${app.slug}`,
    `Id: ${review.id}`,
    `Name: ${review.name}`,
    ...(review.stars ? [`Stars: ${review.stars}/5`] : []),
    ...review.pros.map((p) => `+ ${p}`),
    ...review.cons.map((c) => `- ${c}`),
    'Text:',
    ...(review.text ? [review.text] : []),
    END,
  ];
  return { subject: `${SUBJECT}: ${app.name}`, body: lines.join('\n') };
}

const query = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
export const gmailLink = (to: string, { subject, body }: { subject: string; body: string }) => `https://mail.google.com/mail/?${query({ view: 'cm', fs: '1', to, su: subject, body })}`;
export const mailLink = (to: string, { subject, body }: { subject: string; body: string }) => `mailto:${to}?${query({ subject, body: body.replaceAll('\n', '\r\n') })}`;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** The text of an HTML e-mail the way it looks on the screen. */
export function htmlText(html: string) {
  let out = '';
  const fresh = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  const visible = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '');
  for (const [part] of visible.matchAll(/<[^>]*>|[^<]+|</g)) {
    if (/^<br\b/i.test(part)) out += '\n';
    else if (/^<\/?(div|p|blockquote|table|tr|ul|ol|li|h\d)\b/i.test(part)) fresh();
    else if (!/^<[^>]+>$/.test(part)) {
      const shown = part.replace(/\s+/g, ' ');
      out += (/(^|\n)$/.test(out) ? shown.trimStart() : shown).replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, ten, hex, name) => {
        const code = ten ? Number(ten) : hex ? parseInt(hex, 16) : 0;
        if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : '';
        return NAMED[String(name).toLowerCase()] ?? all;
      });
    }
  }
  return out;
}

const FIELD = /^(App:|Id:|Name:|Stars:|Text:|[+-] |=== )/;
/** Mail programs break long lines of plain text. A line was broken when the next word wouldn't have fitted in it. */
function unwrap(lines: string[]) {
  const out: string[] = [];
  let last = '';
  let inText = false;
  for (const line of lines) {
    const word = line.trimStart().split(/\s/)[0];
    const broken = last.length >= 50 && word && last.trimEnd().length + 1 + word.length > 72 && !(inText ? line.startsWith('=== ') : FIELD.test(line));
    if (broken) out[out.length - 1] = `${out.at(-1)!.trimEnd()} ${line.trimStart()}`;
    else out.push(line);
    if (line.trim() === 'Text:') inText = true;
    last = line;
  }
  return out;
}

/** Undefined when the e-mail isn't a whole review. What is inside still has to go through checkReview. */
export function readMail(text: string, wrapped = false): { slug: string; review: Review } | undefined {
  const start = text.indexOf(START);
  const end = text.lastIndexOf(END);
  if (start < 0 || end < start) return undefined;
  let lines = text.slice(start + START.length, end).replaceAll('\r\n', '\n').replaceAll('\u00a0', ' ').split('\n');
  if (wrapped) lines = unwrap(lines);
  const at = lines.findIndex((l) => l.trim() === 'Text:');
  if (at < 0) return undefined;
  const head = lines.slice(0, at).map((l) => l.trim());
  const value = (key: string) => head.find((l) => l.startsWith(`${key}:`))?.slice(key.length + 1).trim();
  const points = (sign: string) => head.filter((l) => l.startsWith(`${sign} `)).map((l) => l.slice(2));
  const slug = value('App') ?? '';
  const { data, problems } = checkReview({
    id: value('Id'),
    name: value('Name'),
    stars: value('Stars')?.split('/')[0],
    pros: points('+'),
    cons: points('-'),
    text: lines.slice(at + 1).map((l) => l.trimEnd()).join('\n'),
  });
  return /^[a-z0-9-]+$/.test(slug) && !Object.keys(problems).length ? { slug, review: data } : undefined;
}
