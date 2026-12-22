import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { startReview, type Approved } from '../server.ts';
import { pretendGitHub } from './github.ts';

const REAL = path.join(import.meta.dirname, '../..');
const PNG = new Uint8Array(fs.readFileSync(path.join(REAL, 'src/content/apps/okpass/icon.png')));
const ICON = '11111111-1111-4111-8111-111111111111';
const OCTO = { id: 583231, login: 'octocat' };
const SPAGY = { id: 99895158, login: 'Spagy69' };
const app = (more: object = {}) => ({ name: 'Žába', type: 'game', color: '#ff8800', tagline: { cs: 'Skáče' }, about: { cs: 'Hra.' }, genres: ['arcade'], icon: ICON, version: { version: '1.0', files: [{ platform: 'windows', url: 'https://example.com/a.exe' }] }, ...more });

let repo = '';
let github: ReturnType<typeof pretendGitHub>;
let review: Awaited<ReturnType<typeof startReview>>;
let approved: Approved[];
let cookie = '';
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: repo, stdio: 'pipe' });
const ask = (route: string, body?: object, origin = review.origin) => fetch(review.origin + route, { headers: { cookie, ...(body ? { origin } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
const state = async () => (await ask('/api/state')).json();

beforeEach(async () => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  for (const d of ['src/content/apps/strava-cz-api', 'src/data', 'src/assets/developers']) fs.cpSync(path.join(REAL, d), path.join(repo, d), { recursive: true });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'x');
  github = pretendGitHub(PNG);
  approved = [];
  review = await startReview({ repo, reveal: () => {}, memory: { load: () => approved, save: (a) => (approved = a) }, fetch: github.fetch });
  cookie = (await fetch(review.url, { redirect: 'manual' })).headers.get('set-cookie')!.split(';')[0];
});
afterEach(() => {
  review.stop();
  fs.rmSync(repo, { recursive: true, force: true });
});

test('from an issue to a commit that closes it', async () => {
  github.open(5, OCTO, github.attach(app(), { [ICON]: PNG }));
  github.open(6, OCTO, null);
  github.open(7, OCTO, 'x', { pull_request: {} });
  let now = await state();
  assert.deepEqual(now.submissions.map((s: { number: number; user: object }) => [s.number, s.user]), [[5, { ...OCTO, name: 'octocat' }]]);
  const { id, slug } = now.submissions[0];
  const icon = await ask(`/api/picture?id=${ICON}&slug=${slug}`);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  assert.deepEqual(new Uint8Array(await icon.arrayBuffer()), PNG);

  assert.equal((await ask('/api/approve', { id })).status, 200);
  assert.ok(fs.existsSync(path.join(repo, 'src/content/apps/zaba/icon.png')));
  now = await state();
  assert.deepEqual([now.submissions, now.changed, now.commit, now.unclosed], [[], ['zaba'], 'Add Žába (closes #5)', []]);
  git('add', '.');
  git('commit', '-qm', 'x');
  now = await state();
  assert.deepEqual([now.commit, now.unclosed.length], ['', 1]);

  // The same name again would replace an app that is in the store.
  github.open(8, OCTO, github.attach(app({ about: { cs: 'Jiná.' } }), { [ICON]: PNG }));
  const again = (await state()).submissions[0];
  assert.match((await (await ask('/api/approve', { id: again.id })).json()).problem, /už v obchodě je/);
  github.close(5);
  assert.deepEqual((await state()).unclosed, []);
  assert.deepEqual(approved, []);
});

test('only the author can update, and only their comments count', async () => {
  const update = app({ slug: 'strava-cz-api', name: 'strava-cz-api', type: 'tool', icon: 'keep:icon.png', version: undefined });
  github.open(1, OCTO, github.attach(update));
  github.open(2, SPAGY, 'Zapomněl jsem zip');
  let { submissions } = await state();
  assert.match(submissions[0].problem, /není její autor/);
  assert.match(submissions[1].problem, /chybí zip/);
  assert.equal((await ask('/api/approve', { id: submissions[0].id })).status, 400);

  github.comment(2, OCTO, github.attach({ ...update, name: 'Hacked' }));
  assert.match((await state()).submissions[1].problem, /chybí zip/);
  github.comment(2, SPAGY, github.attach(update));
  const seen = (await state()).submissions[1];
  assert.equal(seen.data.name, 'strava-cz-api');
  // Another ZIP arrives after the owner looked, so the approval doesn't go through.
  github.comment(2, SPAGY, github.attach({ ...update, name: 'strava 2' }));
  assert.match((await (await ask('/api/approve', { id: seen.id })).json()).problem, /mezitím změnila/);
  assert.equal(git('status', '--porcelain').toString(), '');
  submissions = (await state()).submissions;
  assert.equal((await ask('/api/approve', { id: submissions[1].id })).status, 200);
  assert.equal((await state()).commit, 'Update strava 2 (closes #2)');
});

test('broken ZIPs are shown with a reason and stop nothing else', async () => {
  github.open(1, OCTO, github.attach('{nonsense'));
  github.open(2, OCTO, github.attach(app()));
  github.open(3, OCTO, github.attach(app(), { [ICON]: new TextEncoder().encode('<svg>') }));
  github.open(4, OCTO, github.attach(app({ about: { cs: '<script>' } }), { [ICON]: PNG }));
  github.open(5, OCTO, 'https://github.com/user-attachments/files/9/gone.zip');
  github.open(6, OCTO, 'https://evil.example/user-attachments/files/9/store-x.zip');
  github.open(7, OCTO, github.attach(app(), { [ICON]: PNG }));
  const { submissions } = await state();
  assert.deepEqual(submissions.map((s: { problem?: string }) => s.problem?.slice(0, 20)), ['Soubor s údaji v zip', 'V zipu chybí některý', 'V zipu chybí některý', 'Údaje neprošly kontr', 'Zip nejde stáhnout (', 'V issue chybí zip z ', undefined]);
  assert.ok(!github.asked.some((u) => u.includes('evil')));
});

test('other websites can’t use the review app', async () => {
  assert.equal((await fetch(`${review.origin}/api/state`)).status, 403);
  assert.equal((await ask('/api/approve', { id: '1' }, 'https://evil.example')).status, 403);
});
