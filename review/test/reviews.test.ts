import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import type { Review } from '../../src/lib/review.ts';
import { Told } from '../inbox.ts';
import type { Account, Letter } from '../mail.ts';
import { startReview } from '../server.ts';

const REAL = path.join(import.meta.dirname, '../..');
const SLUG = 'strava-cz-api';
const PASSWORD = 'abcd efgh ijkl mnop';
const review = (id: string, more: Partial<Review> = {}): Review => ({ id, name: 'Petr', text: 'Dobré', pros: [], cons: [], ...more });
const letter = (r: Review, more: Partial<Letter> = {}): Letter => ({ slug: SLUG, review: r, from: 'petr@example.com', date: '2026-12-24T10:00:00.000Z', ...more });

let repo = '';
let box: Letter[];
let account: Account | undefined;
let deleted: string[] | undefined;
let down = false;
let server: Awaited<ReturnType<typeof startReview>>;
let cookie = '';
const file = () => path.join(repo, 'src/content/apps', SLUG, 'reviews.yml');
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: repo, stdio: 'pipe' });
async function ask(route: string, body?: object) {
  const response = await fetch(server.origin + route, { headers: { cookie, ...(body ? { origin: server.origin } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  return { ok: response.ok, ...(await response.json()) };
}

beforeEach(async () => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'reviews-'));
  for (const d of [`src/content/apps/${SLUG}`, 'src/data', 'src/assets/developers']) fs.cpSync(path.join(REAL, d), path.join(repo, d), { recursive: true });
  fs.rmSync(file(), { force: true });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'x');
  box = [];
  down = false;
  account = deleted = undefined;
  server = await startReview({
    repo,
    reveal: () => {},
    memory: { load: () => [], save: () => {} },
    account: { load: () => account, save: (v) => (account = v) },
    deleted: { load: () => deleted, save: (v) => (deleted = v) },
    mail: {
      async read() {
        if (down) throw new Told('Gmail nejede');
        return { letters: box, broken: 0 };
      },
    },
  });
  cookie = (await fetch(server.url, { redirect: 'manual' })).headers.get('set-cookie')!.split(';')[0];
});
afterEach(() => {
  server.stop();
  fs.rmSync(repo, { recursive: true, force: true });
});

test('the password', async () => {
  assert.equal((await ask('/api/reviews')).connected, false);
  assert.match((await ask('/api/connect', { password: 'MojeHeslo123' })).problem, /není heslo aplikace/);
  down = true;
  assert.equal((await ask('/api/connect', { password: PASSWORD })).problem, 'Gmail nejede');
  assert.equal(account, undefined);
  down = false;
  const now = await ask('/api/connect', { password: PASSWORD });
  assert.equal(now.connected, true);
  assert.equal(account!.pass, 'abcdefghijklmnop');
  assert.ok(!JSON.stringify(now).includes(account!.pass));
  assert.equal((await ask('/api/disconnect', {})).connected, false);
  assert.equal(account, undefined);
});

test('from an e-mail to the website, with an answer, a change and a deletion', async () => {
  const first = review('aaaaaaaa1', { stars: 4, text: 'Řádek\n\n- druhý: "x"', pros: ['vypadá to dobře'], cons: ['Seká se to'] });
  box = [letter(first), letter(first), letter(review('aaaaaaaa2'), { date: '2026-12-26T10:00:00.000Z' }), letter(review('aaaaaaaa3'), { slug: 'neznama' })];
  let now = await ask('/api/connect', { password: PASSWORD });
  assert.deepEqual(now.incoming.map((i: { review: Review }) => i.review.id), ['aaaaaaaa1', 'aaaaaaaa2']);
  assert.equal(now.incoming[0].from, 'petr@example.com');

  now = await ask('/api/save-review', { slug: SLUG, review: { ...first, reply: '' } });
  now = await ask('/api/save-review', { slug: SLUG, review: { ...review('aaaaaaaa2'), text: 'Upravené', reply: 'Díky!' } });
  assert.deepEqual(now.incoming, []);
  const [second, saved] = now.published[0].reviews;
  assert.deepEqual(saved, { ...first, date: '2026-12-24' });
  assert.deepEqual([second.text, second.reply.text, second.date], ['Upravené', 'Díky!', '2026-12-26']);
  assert.ok(!fs.readFileSync(file(), 'utf8').includes('petr@example.com'));
  assert.deepEqual((await ask('/api/state')).changed, [SLUG]);

  assert.match((await ask('/api/save-review', { slug: SLUG, review: { ...first, name: '', stars: 7 } })).problem, /Jméno: chybí\nHvězdičky/);
  assert.equal((await ask('/api/save-review', { slug: SLUG, review: review('bbbbbbbb1') })).ok, false);
  assert.equal((await ask('/api/save-review', { slug: '../x', review: first })).ok, false);

  // Deleted ones don't come back from the mailbox.
  await ask('/api/delete-review', { slug: SLUG, id: 'aaaaaaaa1' });
  await ask('/api/delete-review', { slug: SLUG, id: 'aaaaaaaa2' });
  assert.equal(fs.existsSync(file()), false);
  now = await ask('/api/reviews');
  assert.deepEqual([now.incoming, now.published], [[], []]);
});

test('what is on the website is there even when Gmail is not', async () => {
  box = [letter(review('aaaaaaaa1'))];
  await ask('/api/connect', { password: PASSWORD });
  await ask('/api/save-review', { slug: SLUG, review: review('aaaaaaaa1') });
  down = true;
  const now = await ask('/api/reviews');
  assert.deepEqual([now.problem, now.published.length], ['Gmail nejede', 1]);
});
