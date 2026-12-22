import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { parse } from 'yaml';
import { COLLECTIONS } from '../../src/data/taxonomy.ts';
import { checkSubmission } from '../../src/lib/submission.ts';
import { current, writeSubmission, type Sent } from '../writer.ts';

const REAL = path.join(import.meta.dirname, '../..');
const ID = (n: number) => `${n}1111111-1111-4111-8111-111111111111`;
const PNG = new Uint8Array(fs.readFileSync(path.join(REAL, 'src/content/apps/okpass/icon.png')));
const WEBP = new Uint8Array(fs.readFileSync(path.join(REAL, 'src/content/apps/fetch/1.webp')));
const pictures = async (id: string) => (id === ID(1) ? PNG : WEBP);
const avatar = async () => PNG;
let repo = '';

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  for (const d of ['src/content/apps/fetch', 'src/content/apps/strava-cz-api', 'src/data', 'src/assets/developers']) fs.cpSync(path.join(REAL, d), path.join(repo, d), { recursive: true });
});
afterEach(() => fs.rmSync(repo, { recursive: true }));
const OCTO = { id: 583231, login: 'octo-cat', name: 'Octo "Cat"' };
const app = (more: object = {}, user = OCTO, slug = 'yes-it-s-a-hra'): Sent => ({
  id: 'x',
  slug,
  update: slug !== 'yes-it-s-a-hra',
  created: 0,
  user,
  data: {
    name: "Yes: it's #a hra",
    type: 'game',
    color: '#ff8800',
    tagline: { en: '', cs: '- true: # "ne" \'jo\'' },
    about: { en: '', cs: '---\nname: x\n---\n\n- jedna\n- dvě' },
    genres: ['blocks', 'arcade'],
    features: [],
    collections: ['players'],
    icon: ID(1),
    shots: [ID(2), ID(3)],
    version: { version: '1.0', prerelease: true, files: [{ platform: 'windows', url: 'https://example.com/a.exe', sizeMB: 3 }], notes: { en: '  - x: y\n#ne', cs: '' } },
    message: '',
    ...more,
  } as Sent['data'],
});
const list = (slug: string) => fs.readdirSync(path.join(repo, 'src/content/apps', slug)).sort();
const file = (...p: string[]) => fs.readFileSync(path.join(repo, 'src', ...p), 'utf8');

test('a new app from a new author', async () => {
  await writeSubmission(repo, app(), pictures, avatar, '2026-12-24');
  assert.deepEqual(list('yes-it-s-a-hra'), ['1.webp', '2.webp', 'icon.png', 'index.cs.md', 'index.md', 'versions.yml']);
  const now = current(repo, 'yes-it-s-a-hra')!;
  assert.equal(now.name, "Yes: it's #a hra");
  assert.equal(now.tagline.en, '- true: # "ne" \'jo\'');
  assert.deepEqual(now.developers, ['octo-cat']);
  assert.equal(now.about.cs, now.about.en);
  assert.match(now.about.en, /^---\nname: x/);
  const { versions } = parse(file('content/apps/yes-it-s-a-hra/versions.yml'));
  assert.deepEqual(versions, [{ version: '1.0', date: '2026-12-24', prerelease: true, files: [{ platform: 'windows', url: 'https://example.com/a.exe', sizeMB: 3 }], notes: { en: '- x: y\n#ne', cs: '- x: y\n#ne' } }]);
  assert.match(file('content/apps/yes-it-s-a-hra/versions.yml'), /version: '1\.0'/);
  assert.deepEqual(JSON.parse(file('data/developers.json'))['octo-cat'], { name: 'Octo "Cat"', github: 'octo-cat', id: 583231 });
  assert.ok(fs.existsSync(path.join(repo, 'src/assets/developers/octo-cat.png')));
  // The same approval again, for example after the internet dropped, changes nothing.
  const before = file('content/apps/yes-it-s-a-hra/index.md');
  await writeSubmission(repo, app(), pictures, avatar, '2026-12-24');
  assert.equal(file('content/apps/yes-it-s-a-hra/index.md'), before);
});

test('an update keeps old versions, own collections and phrases', async () => {
  const me = { id: 229726063, login: 'OpiKula2877', name: 'OpiKula' };
  const update = { slug: 'fetch', name: 'Fetch', type: 'app', collections: [], icon: 'keep:icon.png', shots: ['keep:12.webp', ID(1), 'keep:1.webp'], version: { version: '1.1.0', prerelease: false, files: [{ platform: 'android', url: 'https://example.com/b.apk' }], notes: { en: 'a\nb', cs: 'c' } } };
  const twelve = fs.readFileSync(path.join(repo, 'src/content/apps/fetch/12.webp'));
  await writeSubmission(repo, app(update, me, 'fetch'), pictures, avatar, '2026-12-24');
  assert.deepEqual(list('fetch'), ['1.webp', '2.png', '3.webp', 'icon.png', 'index.cs.md', 'index.md', 'versions.yml']);
  assert.deepEqual(fs.readFileSync(path.join(repo, 'src/content/apps/fetch/1.webp')), twelve);
  const now = current(repo, 'fetch')!;
  assert.deepEqual(now.collections, ['ok-apps']);
  assert.deepEqual((now as unknown as { highlights: { cs: string[] } }).highlights.cs, ['Šifrované chaty', 'Vlastní server', 'Videohovory']);
  assert.equal(now.repo, undefined);
  const { versions } = parse(file('content/apps/fetch/versions.yml'));
  assert.deepEqual(versions.map((v: { version: string }) => v.version), ['1.1.0', '1.0.0']);
  assert.equal(JSON.parse(file('data/developers.json'))['octo-cat'], undefined);
});

test('either author of a shared app may update it, nobody else', async () => {
  const update = { slug: 'strava-cz-api', name: 'strava-cz-api', type: 'tool', icon: 'keep:icon.png', shots: [], version: undefined };
  await writeSubmission(repo, app(update, { id: 99895158, login: 'Renamed', name: 'x' }, 'strava-cz-api'), pictures, avatar);
  assert.deepEqual(current(repo, 'strava-cz-api')!.developers, ['kralicekgamer', 'spagy69']);
  await assert.rejects(writeSubmission(repo, app(update, OCTO, 'strava-cz-api'), pictures, avatar), /patří někomu jinému/);
});

test('nothing is written when something is wrong', async () => {
  const before = file('data/developers.json');
  const bad = async () => new TextEncoder().encode('<svg>');
  await assert.rejects(writeSubmission(repo, app(), bad, avatar), /není obrázek/);
  await assert.rejects(writeSubmission(repo, app({ about: { en: '<script>', cs: '' } }), pictures, avatar), /neprošly/);
  await assert.rejects(writeSubmission(repo, app({}, OCTO, 'other'), pictures, avatar), /nesedí/);
  await assert.rejects(writeSubmission(repo, app({ name: 'Fetch' }, OCTO, 'yes-it-s-a-hra'), pictures, avatar), /nesedí/);
  await assert.rejects(writeSubmission(repo, { ...app({ name: 'Fetch' }), slug: 'fetch' }, pictures, avatar), /patří někomu jinému/);
  await assert.rejects(writeSubmission(repo, app({ slug: 'fetch', icon: 'keep:99.png' }, { id: 229726063, login: 'a', name: 'a' }, 'fetch'), pictures, avatar), /v obchodě není/);
  assert.ok(!fs.existsSync(path.join(repo, 'src/content/apps/yes-it-s-a-hra')));
  assert.equal(file('data/developers.json'), before);
  assert.equal(list('fetch').length, 16);
});

test('every app in the store can be sent as an update of itself', () => {
  for (const slug of fs.readdirSync(path.join(REAL, 'src/content/apps'))) {
    const now = current(REAL, slug)!;
    const { problems } = checkSubmission({ ...now, slug, icon: `keep:${now.icon}`, shots: now.shots.map((s) => `keep:${s}`), collections: now.collections?.filter((c) => !('own' in COLLECTIONS[c])) });
    assert.deepEqual(problems, {}, slug);
  }
});
