// Reads the ZIP somebody attached. It comes from a stranger, so every size is limited before anything is unpacked.
import { inflateRawSync } from 'node:zlib';

const MOST_FILES = 30;
const MOST_BYTES = 2_500_000;

export function unzip(input: Uint8Array) {
  const zip = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error('Příloha není zip.');
  const count = zip.readUInt16LE(end + 10);
  if (count > MOST_FILES) throw new Error('V zipu je moc souborů.');
  const files = new Map<string, Uint8Array>();
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('Zip je poškozený.');
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const name = zip.toString('utf8', at + 46, at + 46 + zip.readUInt16LE(at + 28));
    const local = zip.readUInt32LE(at + 42);
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (name.endsWith('/')) continue;
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const bytes = zip.subarray(from, from + packed);
    if (method !== 0 && method !== 8) throw new Error('Zip používá kompresi, kterou neumím přečíst.');
    if (packed > MOST_BYTES || bytes.length !== packed) throw new Error('Zip je poškozený nebo je v něm moc velký soubor.');
    // Names are only looked up in this map and never become paths. Somebody may have packed the folder again, so it's left out.
    files.set(name.split(/[\\/]/).pop()!, method ? inflateRawSync(bytes, { maxOutputLength: MOST_BYTES }) : bytes);
  }
  return files;
}
