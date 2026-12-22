import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { unzip } from '../review/unzip.ts';
import { zip } from '../src/lib/zip.ts';

const text = (s: string) => new TextEncoder().encode(s);

test('what the form packs, the review app reads', () => {
  const files = unzip(zip([{ name: 'a.json', bytes: text('{"é":1}') }, { name: 'b.png', bytes: new Uint8Array(70_000).fill(7) }, { name: 'empty', bytes: text('') }]));
  assert.deepEqual([...files.keys()], ['a.json', 'b.png', 'empty']);
  assert.equal(Buffer.from(files.get('a.json')!).toString(), '{"é":1}');
  assert.ok(Buffer.from(files.get('b.png')!).equals(Buffer.alloc(70_000, 7)));
});

test('a ZIP packed again by another program works, a bomb and rubbish don’t', () => {
  /** Swaps the content for a compressed one, the way other programs pack it. */
  const deflated = (plain: Uint8Array) => {
    const packed = deflateRawSync(plain);
    const out = Buffer.from(zip([{ name: 'folder/a.json', bytes: packed }]));
    out.writeUInt16LE(8, 8);
    out.writeUInt16LE(8, out.indexOf(Buffer.from('PK\x01\x02', 'latin1')) + 10);
    return out;
  };
  assert.equal(Buffer.from(unzip(deflated(text('hello'.repeat(100)))).get('a.json')!).toString(), 'hello'.repeat(100));
  assert.throws(() => unzip(deflated(new Uint8Array(50_000_000))));
  assert.throws(() => unzip(text('not a zip')));
  assert.throws(() => unzip(zip(Array.from({ length: 31 }, (_, i) => ({ name: String(i), bytes: text('') })))));
  assert.throws(() => unzip(Buffer.from(zip([{ name: 'a', bytes: text('abc') }])).subarray(10)));
});
