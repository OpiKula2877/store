// node --test test/*.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { checkSubmission, goodUrl, pictureKind, slugOf, textProblem } from '../src/lib/submission.ts';

const id = '11111111-1111-4111-8111-111111111111';
const good = () => ({
  name: ' Moje   hra ',
  type: 'game',
  color: '#FF0000',
  tagline: { en: 'A game' },
  about: { en: 'Text' },
  genres: ['action'],
  icon: id,
  version: { version: '1.0', files: [{ platform: 'windows', url: 'https://example.com/a.zip', sizeMB: '12,5'.replace(',', '.') }] },
});

test('a good submission is cleaned up and nothing extra gets through', () => {
  const { data, problems } = checkSubmission({ ...good(), developers: ['opikula'], evil: 1 });
  assert.deepEqual(problems, {});
  assert.equal(data.name, 'Moje hra');
  assert.equal(data.color, '#ff0000');
  assert.equal(data.version!.files[0].sizeMB, 12.5);
  assert.ok(!('evil' in data) && !('developers' in data));
});

test('nonsense never throws', () => {
  for (const x of [null, undefined, 1, 'x', [], {}, { name: {}, genres: 'action', version: 5, shots: {}, tagline: [] }, { version: { files: [null, 1] } }]) {
    assert.ok(Object.keys(checkSubmission(x).problems).length > 0);
  }
  for (const type of ['constructor', '__proto__', 'toString']) assert.equal(checkSubmission({ ...good(), type }).problems.type, 'badChoice');
});

test('problems are reported where they are', () => {
  const p = (more: object) => checkSubmission({ ...good(), ...more }).problems;
  assert.deepEqual(p({ name: '###' }), { name: 'badName' });
  assert.deepEqual(p({ icon: 'keep:icon.png' }), { icon: 'badPicture' });
  assert.deepEqual(p({ icon: 'keep:../../x.png', slug: 'a' }), { icon: 'badPicture' });
  assert.deepEqual(p({ slug: '../x' }), { slug: 'badChoice' });
  assert.deepEqual(p({ collections: ['ok-apps'] }), { collections: 'badChoice' });
  assert.deepEqual(p({ version: undefined }), { version: 'noVersion' });
  assert.deepEqual(p({ version: { version: '../1', files: [{ platform: 'windows', url: 'http://a.cz/x' }] } }), { 'version.version': 'badVersion', 'version.files.0.url': 'badUrl' });
});

test('only plain web links', () => {
  assert.ok(goodUrl('https://github.com/a/b/releases/download/v1/x.exe'));
  for (const bad of ['http://a.cz', 'javascript:alert(1)', 'https://a:b@c.cz', 'https://a.cz/"x', 'https://localhost/x', 'https://a.cz/ x', '//a.cz', '']) assert.ok(!goodUrl(bad), bad);
});

test('texts can’t carry HTML or strange links', () => {
  for (const ok of ['**bold** and `code`, 3 < 5 & 6 > 2', '- [web](https://example.com)\n- x', 'A & B', 'it’s <3']) assert.equal(textProblem(ok), undefined, ok);
  for (const bad of ['<script>', '<img src=x onerror=1>', '<!-- x', '</p>', '[x](javascript:alert(1))', '[x](java&#115;cript:alert(1))', '[x](javascript&colon;1)', '[x]: javascript:1', '![x](https://a.cz/i.png)', '[x](\njavascript:1)', '[x](/relative)'])
    assert.ok(textProblem(bad), bad);
});

test('names of folders', () => {
  assert.equal(slugOf('Příliš žluťoučký kůň!'), 'prilis-zlutoucky-kun');
  assert.equal(slugOf('a'.repeat(39) + ' bcd'), 'a'.repeat(39));
});

test('pictures are recognised by their bytes', () => {
  assert.equal(pictureKind(fs.readFileSync('src/content/apps/fetch/icon.png')), 'png');
  assert.equal(pictureKind(fs.readFileSync('src/content/apps/fetch/1.webp')), 'webp');
  assert.equal(pictureKind(Buffer.from('<svg>')), undefined);
});

test('texts already in the store pass, so their authors can update them', () => {
  for (const slug of fs.readdirSync('src/content/apps')) {
    for (const file of ['index.md', 'index.cs.md']) {
      const text = fs.readFileSync(`src/content/apps/${slug}/${file}`, 'utf8').replace(/^---[\s\S]*?\n---/, '');
      assert.equal(textProblem(text), undefined, `${slug}/${file}`);
      assert.ok(text.length < 5000);
    }
  }
});
