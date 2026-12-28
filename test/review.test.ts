import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkReview, gmailLink, htmlText, readMail, writeMail, type Review } from '../src/lib/review.ts';

const APP = { slug: 'fetch', name: 'Fetch' };
const FULL: Review = { id: 'abcdef123456', name: 'Příšerně Žluťoučký', stars: 4, text: 'Dobré.\n\n- není to mínus\nText:\nKonec <b> & "x"', pros: ['vypadá to dobře', 'dobře to funguje'], cons: ['Seká se to'] };
const COMMENT: Review = { id: 'abcdef123457', name: 'Petr', text: 'Kdy bude nová verze?', pros: [], cons: [] };
/** What Gmail makes from the text of a new message. */
const gmailHtml = (body: string) =>
  `<html><head><style>p{}</style></head><body><div dir="ltr">${body
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;')
    .split('\n')
    .map((l, i) => (i % 2 ? `<div>${l || '<br>'}</div>` : `${l}${l ? '' : '<br>'}`))
    .join('\r\n')}</div><br clear="all">-- <br>Podpis</body></html>`;
const wrap = (text: string) =>
  text
    .split('\n')
    .flatMap((l) => l.match(/.{1,72}(?:\s|$)|\S+/g) ?? [''])
    .map((l) => l.trimEnd())
    .join('\r\n');

test('a review survives the way through Gmail', () => {
  for (const review of [FULL, COMMENT]) {
    const { body } = writeMail(APP, review, 'Klikni na Odeslat.');
    assert.deepEqual(readMail(body), { slug: 'fetch', review });
    assert.deepEqual(readMail(htmlText(gmailHtml(body))), { slug: 'fetch', review });
    assert.deepEqual(readMail(`${wrap(body)}\r\n-- \r\nPodpis`, true), { slug: 'fetch', review });
  }
});

test('lines broken by a mail program are joined again', () => {
  const long = { ...FULL, pros: ['slovo '.repeat(13).trim(), 'krátké'], cons: ['a'.repeat(70), 'b'], text: `${'Dlouhá věta o aplikaci. '.repeat(13).trim()}\nDruhý řádek.` };
  assert.deepEqual(readMail(wrap(writeMail(APP, long, 'x').body), true)?.review, long);
});

test('a full review fits into a link', () => {
  const full = { ...FULL, name: 'ž'.repeat(40), text: 'Příliš žluťoučký kůň úpěl. '.repeat(40).slice(0, 1000), pros: Array(5).fill('Příliš žluťoučký kůň '.repeat(4).slice(0, 80)), cons: Array(5).fill('b'.repeat(80)) };
  assert.ok(gmailLink('a@example.com', writeMail(APP, full, 'x')).length < 8000);
});

test('nonsense is refused', () => {
  for (const x of [undefined, null, 1, [], { pros: 'x', name: {} }]) assert.ok(Object.keys(checkReview(x).problems).length);
  assert.equal(checkReview({ ...COMMENT, text: ' ' }).problems.text, 'empty');
  assert.deepEqual(checkReview({ ...COMMENT, text: '', stars: 5 }).problems, {});
  assert.equal(checkReview({ ...COMMENT, stars: 6 }).problems.stars, 'badStars');
  assert.equal(checkReview({ ...COMMENT, pros: Array(6).fill('x') }).problems.pros, 'tooMany');
  const { body } = writeMail(APP, FULL, 'x');
  for (const bad of ['', body.replace('=== END ===', ''), body.replace('App: fetch', 'App: ../x'), body.replace(/Id:.*/, ''), body.replace('4/5', '9/5')]) assert.equal(readMail(bad), undefined);
});
