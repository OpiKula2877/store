import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { parse } from 'yaml';
import { LIMITS, textProblem } from '../../src/lib/submission.ts';
import { NoClaude, type Ask } from '../claude.ts';
import { clean, iconUrls, newer, repoOf, shotUrls, systemOf, type Release } from '../github.ts';
import { openStore } from '../store.ts';

const REAL = path.join(import.meta.dirname, '../..');
const PNG = fs.readFileSync(path.join(REAL, 'src/content/apps/okpass/icon.png'));
const SHOT = fs.readFileSync(path.join(REAL, 'src/content/apps/gamerune/icon.png'));
const release = (tag: string, date: string, names: string[], more: Partial<Release> = {}): Release => ({ tag_name: tag, name: tag, body: 'Fixes `<NUKE>`', draft: false, prerelease: false, published_at: `${date}T10:00:00Z`, assets: names.map((name) => ({ name, size: 5_242_880, browser_download_url: `https://github.com/a/b/releases/download/${tag}/${name}` })), ...more });

let dir = '';
let repo = '';
let routes: Record<string, unknown>;
let ask: Ask;
let built: () => Promise<void>;
let synced: (slug: string) => Promise<void>;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' }).toString().trim();
const file = (...p: string[]) => fs.readFileSync(path.join(repo, 'src', ...p), 'utf8');
const versions = (slug: string) => parse(file('content/apps', slug, 'versions.yml')).versions;
const open = () =>
  openStore({
    repo,
    api: async (route) => structuredClone(routes[route.split('?')[0]]),
    fetch: (async (url: string) => (/icon|shot|avatars/.test(url) ? new Response((url.includes('shot') ? SHOT : PNG) as BodyInit) : new Response('', { status: 404 }))) as typeof fetch,
    ask: (...a) => ask(...a),
    avatar: async () => new Uint8Array(PNG),
    sync: (slug) => synced(slug),
    build: () => built(),
  });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-'));
  repo = path.join(dir, 'repo');
  for (const d of ['src/content/apps/fetch', 'src/content/apps/strava-cz-api', 'src/data', 'src/assets/developers']) fs.cpSync(path.join(REAL, d), path.join(repo, d), { recursive: true });
  // The store grows, so the tests pretend their own history.
  fs.writeFileSync(path.join(repo, 'src/content/apps/fetch/versions.yml'), "versions:\n  - version: '1.1.2'\n    date: 2026-12-23\n    files:\n      - { platform: android, url: https://github.com/OpiKula2877/Fetch/releases/download/v1.1.2/Fetch-1.1.2.apk, sizeMB: 66.1 }\n    notes:\n      en: Old\n      cs: Staré\n");
  fs.writeFileSync(path.join(repo, 'README.md'), 'x\n');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(dir, 'remote.git')]);
  git('init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', k, v);
  git('add', '.');
  git('commit', '-qm', 'x');
  git('remote', 'add', 'origin', path.join(dir, 'remote.git'));
  git('push', '-q', 'origin', 'main');
  routes = {
    'repos/OpiKula2877/Fetch/releases': [release('v1.2.1', '2026-12-24', ['Fetch-1.2.1-setup.exe', 'Fetch-1.2.1-setup.exe.sig', 'Fetch-1.2.1.apk']), release('v1.3.0', '2026-12-25', ['Fetch.apk'], { draft: true }), release('v1.2.0', '2026-12-24', ['Fetch-1.2.0.apk']), release('v1.1.2', '2026-12-23', ['Fetch-1.1.2.apk'])],
  };
  ask = async (_task, material) => ({ versions: (material as { versions: { version: string }[] }).versions.map((v) => ({ version: v.version, en: `EN ${v.version}`, cs: `CS ${v.version}` })) });
  built = async () => {};
  synced = async () => {};
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

test('files, links and versions are recognised', () => {
  assert.deepEqual(['a.apk', 'a-Setup.exe', 'a-darwin-arm64.zip', 'a_win64.zip', 'a.AppImage', 'a.tar.gz', 'a.exe.sig', 'latest.yml', 'source.zip', 'x.blockmap'].map(systemOf), ['android', 'windows', 'macos', 'windows', 'linux', undefined, null, null, null, null]);
  assert.deepEqual(['https://github.com/a/b', 'github.com/a/b.git', 'https://github.com/a/b/releases?x=1', 'https://github.com/a', 'https://evil.example/github.com/a/b', undefined].map(repoOf), ['a/b', 'a/b', 'a/b', undefined, undefined, undefined]);
  const known = [{ version: '1.0', date: '2026-01-01', files: [{ platform: 'windows' as const, url: 'https://x.example/a-1.0.zip' }] }];
  const found = newer([release('v1.0.0', '2026-01-01', ['a.zip']), release('v1.1', '2026-02-01', ['a-1.1.zip', 'a.txt']), release('v1.2', '2026-03-01', ['notes.txt']), release('v0.9', '2025-01-01', ['a.zip'])], known);
  assert.deepEqual(found.map((v) => [v.version, v.date, v.files.map((f) => f.platform)]), [['1.1', '2026-02-01', ['windows']]]);
});

test('texts from GitHub are made to follow the rules', () => {
  const dirty = '<!-- x --><h1 align="center">Hi</h1>\n![a](b.png) [![b](https://x/y.svg)](https://z)\n`<NUKE>` & a < b &lt;b&gt; &copy; [rel](docs/a.md) [ok](https://a.example/x) <https://a.example>\n[ref]: http://x\n<script>alert(1)</script';
  const out = clean(dirty, 3000);
  assert.equal(textProblem(out), undefined, out);
  assert.match(out, /‹NUKE›/);
  assert.match(out, /\[ok\]\(https:\/\/a\.example\/x\)/);
  assert.ok(clean('word\n'.repeat(2000), LIMITS.notes).length <= LIMITS.notes);
});

test('pictures are found, and only on GitHub', () => {
  const raw = 'https://raw.githubusercontent.com/a/b/main/';
  const readme = '![b](https://img.shields.io/x.png) ![s](docs/shot 1.png) ![s](docs/shot%201.png) <img width="2" src="../up.png"> <img src="/x/shot.webp"> ![l](logo.png) ![e](https://evil.example/a.png)';
  assert.deepEqual(shotUrls(readme, 'README.md', [{ path: 'screenshots/1.png' }, { path: 'src/a.png' }], raw), [`${raw}docs/shot%201.png`, `${raw}x/shot.webp`, `${raw}screenshots/1.png`].filter((u, i, all) => all.indexOf(u) === i));
  assert.equal(iconUrls([{ path: 'a/src/ic_launcher_foreground.png' }, { path: 'assets/icon.png', size: 9000 }, { path: 'public/favicon.png' }, { path: 'web/icons/Icon-512.png' }], raw)[0], `${raw}assets/icon.png`);
});

test('an update adds every missed version with texts in both languages', async () => {
  const store = open();
  const [fetch_, strava] = await store.look();
  assert.deepEqual([fetch_.state, fetch_.next, strava.state], ['new', ['1.2.1', '1.2.0'], 'manual']);
  assert.deepEqual((await store.update('fetch')).versions, ['1.2.1', '1.2.0']);
  const now = versions('fetch');
  assert.deepEqual(now.map((v: { version: string }) => v.version), ['1.2.1', '1.2.0', '1.1.2']);
  assert.deepEqual(now[0].files.map((f: { platform: string; sizeMB: number }) => [f.platform, f.sizeMB]), [['windows', 5], ['android', 5]]);
  assert.deepEqual(now[0].notes, { en: 'EN 1.2.1', cs: 'CS 1.2.1' });
  assert.deepEqual((await store.update('fetch')).versions, []);
  await assert.rejects(store.update('../data'), /nejde/);
});

test('without Claude the notes stay as they are, and a refused file goes back', async () => {
  ask = async () => {
    throw new NoClaude('Claude je odhlášený.');
  };
  synced = async () => {
    throw new Error('no');
  };
  const before = file('content/apps/fetch/versions.yml');
  await assert.rejects(open().update('fetch'), /no/);
  assert.equal(file('content/apps/fetch/versions.yml'), before);
  synced = async () => {};
  assert.match((await open().update('fetch')).warning!, /odhlášený/);
  assert.equal(versions('fetch')[0].notes.cs, 'Fixes `‹NUKE›`');
});

const pretendRepo = () => {
  Object.assign(routes, {
    'repos/octo/Frog-Game': { full_name: 'octo/Frog-Game', name: 'Frog-Game', description: 'A frog', html_url: 'https://github.com/octo/Frog-Game', private: false, default_branch: 'main', owner: { id: 7, login: 'octo', avatar_url: 'https://avatars.githubusercontent.com/u/7' } },
    'repos/octo/Frog-Game/readme': { path: 'README.md', content: Buffer.from('# Frog\nIt jumps.\n![s](shot.png)').toString('base64') },
    'repos/octo/Frog-Game/git/trees/main': { tree: [{ path: 'icon.png', type: 'blob', size: 9000 }] },
    'repos/octo/Frog-Game/releases': [release('v2.0', '2026-05-05', ['frog.zip'])],
  });
  ask = async () => ({ name: 'Žabák', tagline: { en: 'Jumps', cs: 'Skáče' }, about: { en: 'A <b>frog</b>.', cs: 'Žába.' }, type: 'game', genres: ['arcade'], features: [], notes: { en: '', cs: '' } });
};

test('a new app from a link, looked over before it is added', async () => {
  pretendRepo();
  const store = open();
  await assert.rejects(store.draft('https://github.com/OpiKula2877/fetch'), /není, nebo je soukromé/);
  await assert.rejects(store.draft('ahoj'), /není odkaz/);
  const draft = await store.draft('https://github.com/octo/Frog-Game');
  assert.equal(git('status', '--porcelain'), '');
  assert.deepEqual([draft.data.name, draft.data.about.en, draft.shots.length, draft.icons.length], ['Žabák', 'A frog.', 1, 2]);
  assert.match(draft.data.color, /^#[0-9a-f]{6}$/);
  // The name of the file doesn't say which system it is for.
  await assert.rejects(store.add(draft.id, draft.data), /Soubory 1\. systém: chybí/);
  draft.data.version.files[0].platform = 'windows';
  synced = async () => {
    throw new Error('no');
  };
  await assert.rejects(store.add(draft.id, draft.data), /no/);
  assert.equal(git('status', '--porcelain'), '');
  synced = async () => {};
  assert.deepEqual(await store.add(draft.id, draft.data), { slug: 'zabak' });
  assert.deepEqual(fs.readdirSync(path.join(repo, 'src/content/apps/zabak')).sort(), ['1.webp', 'icon.png', 'index.cs.md', 'index.md', 'versions.yml']);
  assert.equal(JSON.parse(file('data/developers.json')).octo.id, 7);
  assert.equal(String(versions('zabak')[0].date).slice(0, 10), '2026-05-05');
  await assert.rejects(store.draft('https://github.com/octo/frog-game/').catch(async () => store.draft('https://github.com/octo/Frog-Game')), /už v obchodě je/);
});

test('publishing sends only the store, and nothing when the website can’t be built', async () => {
  pretendRepo();
  const store = open();
  await store.update('fetch').catch(() => {});
  ask = async () => {
    throw new Error('x');
  };
  await store.update('fetch');
  fs.writeFileSync(path.join(repo, 'README.md'), 'unfinished\n');
  git('add', 'README.md');
  built = async () => {
    throw new Error('broken website');
  };
  const head = git('rev-parse', 'HEAD');
  await assert.rejects(store.publish([]), /broken website/);
  assert.equal(git('rev-parse', 'HEAD'), head);
  built = async () => {};
  await store.publish([]);
  assert.equal(git('log', '-1', '--format=%B'), 'Update Fetch to 1.2.1');
  assert.equal(git('show', '--name-only', '--format=', 'HEAD'), 'src/content/apps/fetch/versions.yml');
  assert.equal(git('rev-parse', 'origin/main'), git('rev-parse', 'HEAD'));
  assert.equal(git('status', '--porcelain'), 'M  README.md');
  await assert.rejects(store.publish([]), /Není co odeslat/);

  fs.rmSync(path.join(repo, 'src/content/apps/strava-cz-api'), { recursive: true });
  fs.appendFileSync(path.join(repo, 'src/content/apps/fetch/index.md'), 'x\n');
  await store.publish([{ slug: 'fetch', line: 'Update Fetch (closes #5)' }]);
  assert.equal(git('log', '-1', '--format=%B'), 'Update the store\n\n- Update Fetch (closes #5)\n- Remove strava-cz-api');
  fs.writeFileSync(path.join(repo, 'src/content/apps/fetch/reviews.yml'), 'reviews: []\n');
  await store.publish([]);
  assert.equal(git('log', '-1', '--format=%B'), 'Update reviews of Fetch');
  git('checkout', '-qb', 'other');
  await assert.rejects(store.publish([]), /větev other/);
});

test('an app can be removed and brought back until it is published', async () => {
  const store = open();
  const folder = path.join(repo, 'src/content/apps/strava-cz-api');
  assert.throws(() => store.remove('../data'), /v obchodě není/);
  store.remove('strava-cz-api');
  assert.equal(fs.existsSync(folder), false);
  assert.throws(() => store.remove('fetch'), /Poslední/);
  await store.restore('strava-cz-api');
  assert.equal(git('status', '--porcelain'), '');
  await assert.rejects(store.restore('fetch'), /není proč/);
  await assert.rejects(store.restore('../../..'), /není proč/);
  store.remove('strava-cz-api');
  await store.publish([]);
  assert.equal(git('log', '-1', '--format=%B'), 'Remove strava-cz-api');
  assert.equal(git('ls-tree', '-r', '--name-only', 'origin/main', 'src/content/apps/strava-cz-api'), '');
});

test('badges and links by name leave nothing behind', () => {
  assert.equal(clean('[![CI][ci-badge]][ci]\n[![x](a.svg)][y] [Home][home] text\n\n[home]: https://a.example', 500), 'Home text');
});
