// Reviews and comments: those waiting in the mailbox and those in the store, src/content/apps/<slug>/reviews.yml.
import fs from 'node:fs';
import path from 'node:path';
import { Document, parse } from 'yaml';
import { REVIEW, checkReview, type Published, type ReviewProblem } from '../src/lib/review.ts';
import { manyLines } from '../src/lib/text.ts';
import { SITE } from '../src/site.ts';
import { Told } from './inbox.ts';
import type { Account, Letter, Mail } from './mail.ts';
import { STYLE, block, current, folders } from './writer.ts';

export interface Kept<T> {
  load(): T | undefined;
  save(value: T | undefined): void;
}
export interface ReviewOptions {
  repo: string;
  mail: Mail;
  /** Where the password is kept, encrypted. */
  account: Kept<Account>;
  /** Ids of reviews that were deleted, so that they don't come back from the mailbox. */
  deleted: Kept<string[]>;
}

const FIELDS = { id: 'Označení', name: 'Jméno', stars: 'Hvězdičky', text: 'Text', pros: 'Plusy', cons: 'Mínusy' };
const WRONG: Record<ReviewProblem, string> = { missing: 'chybí', tooLong: 'je moc dlouhé', tooMany: 'je jich moc', badStars: 'musí být 1 až 5', badId: 'není v pořádku', empty: 'nemůže být prázdný, když nejsou hvězdičky, plusy ani mínusy' };

export function openReviews({ repo, mail, account, deleted }: ReviewOptions) {
  let letters: Letter[] = [];
  let broken = 0;

  const file = (slug: string) => path.join(folders(repo).apps, slug, 'reviews.yml');
  const read = (slug: string): Published[] =>
    fs.existsSync(file(slug)) ? parse(fs.readFileSync(file(slug), 'utf8')).reviews.map((r: Published) => ({ ...r, text: r.text ?? '', pros: r.pros ?? [], cons: r.cons ?? [] })) : [];
  function write(slug: string, reviews: Published[]) {
    if (!reviews.length) return fs.rmSync(file(slug), { force: true });
    const doc = new Document();
    doc.contents = doc.createNode({
      reviews: reviews.map((r) => ({
        id: r.id,
        name: r.name,
        date: r.date,
        ...(r.stars ? { stars: r.stars } : {}),
        ...(r.text ? { text: block(r.text) } : {}),
        ...(r.pros.length ? { pros: r.pros } : {}),
        ...(r.cons.length ? { cons: r.cons } : {}),
        ...(r.reply ? { reply: { text: block(r.reply.text), date: r.reply.date } } : {}),
      })),
    }) as never;
    fs.writeFileSync(file(slug), doc.toString(STYLE));
  }
  const appOf = (slug: string) => {
    const app = current(repo, slug);
    if (!app) throw new Told('Tahle aplikace v obchodě není.');
    return { slug, name: app.name, icon: app.icon };
  };

  function show(problem?: string) {
    const slugs = fs.readdirSync(folders(repo).apps).filter((s) => current(repo, s));
    const published = slugs.map((slug) => ({ ...appOf(slug), reviews: read(slug) })).filter((a) => a.reviews.length);
    // Anything with an id that was already dealt with is skipped, the same e-mail can come twice.
    const known = new Set([...(deleted.load() ?? []), ...published.flatMap((a) => a.reviews.map((r) => r.id))]);
    const incoming = letters
      .filter((l) => slugs.includes(l.slug) && !known.has(l.review.id) && known.add(l.review.id))
      .map((l) => ({ ...appOf(l.slug), from: l.from, review: { ...l.review, date: l.date.slice(0, 10) } }));
    return { address: SITE.reviews, connected: !!account.load(), problem, broken, incoming, published, limits: REVIEW };
  }

  /** Looks into the mailbox. What is in the store is shown even when that fails. */
  async function load() {
    const who = account.load();
    if (!who) return show();
    try {
      ({ letters, broken } = await mail.read(who));
      return show();
    } catch (error) {
      if (!(error instanceof Told)) throw error;
      return show(error.message);
    }
  }

  async function connect(password: string) {
    const pass = password.replace(/\s/g, '').toLowerCase();
    // The normal password must not even be tried, Google would only refuse it.
    if (!/^[a-z]{16}$/.test(pass)) throw new Told('Tohle není heslo aplikace. Má přesně 16 písmen a vytvoří ti ho Google, tvoje normální heslo k Gmailu sem nepatří.');
    const who = { user: SITE.reviews, pass };
    ({ letters, broken } = await mail.read(who));
    account.save(who);
    return show();
  }
  function disconnect() {
    account.save(undefined);
    letters = [];
    broken = 0;
    return show();
  }

  /** Puts a new review on the website or changes one that is there. */
  function save(slug: string, sent: Record<string, unknown>) {
    appOf(slug);
    const { data, problems } = checkReview(sent);
    const wrong = (Object.entries(problems) as [keyof typeof FIELDS, ReviewProblem][]).map(([k, v]) => `${FIELDS[k]}: ${WRONG[v]}`);
    const answer = manyLines(sent.reply);
    if (answer.length > REVIEW.reply) wrong.push('Odpověď: je moc dlouhá');
    if (wrong.length) throw new Told(wrong.join('\n'));
    const reviews = read(slug);
    const at = reviews.findIndex((r) => r.id === data.id);
    const letter = letters.find((l) => l.slug === slug && l.review.id === data.id);
    if (at < 0 && !letter) throw new Told('Tahle recenze už tu není. Načti je znovu.');
    const before = reviews[at];
    const today = new Date().toISOString().slice(0, 10);
    const made: Published = { ...data, date: before?.date ?? letter!.date.slice(0, 10), ...(answer ? { reply: { text: answer, date: before?.reply?.date ?? today } } : {}) };
    if (before) reviews[at] = made;
    else reviews.push(made);
    write(slug, reviews.sort((a, b) => b.date.localeCompare(a.date)));
    return show();
  }

  /** Deletes it from the website, or from the waiting ones. The e-mail stays in the mailbox. */
  function remove(slug: string, id: string) {
    const reviews = read(appOf(slug).slug);
    if (!reviews.some((r) => r.id === id) && !letters.some((l) => l.review.id === id)) throw new Told('Tahle recenze už tu není. Načti je znovu.');
    if (reviews.some((r) => r.id === id)) write(slug, reviews.filter((r) => r.id !== id));
    deleted.save([...new Set([...(deleted.load() ?? []), id])]);
    return show();
  }

  return { load, connect, disconnect, save, remove };
}
