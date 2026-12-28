import assert from 'node:assert/strict';
import net from 'node:net';
import { afterEach, test } from 'node:test';
import { writeMail, type Review } from '../../src/lib/review.ts';
import { openMail } from '../mail.ts';

const WHO = { user: 'a@example.com', pass: 'abcdefghijklmnop' };
const review: Review = { id: 'aaaaaaaa1', name: 'Žaneta', stars: 4, text: 'Příliš žluťoučký <kůň>', pros: ['vypadá to dobře'], cons: ['Seká se to'] };
const { body } = writeMail({ slug: 'fetch', name: 'Fetch' }, review, 'Klikni na Odeslat.');
const html = `<div dir="ltr">${body.replaceAll('<', '&lt;').replaceAll('\n', '<br>')}</div>`;
const base64 = (text: string) => Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n');

/** A mailbox with just enough of IMAP. */
function pretendMailbox(boxes: Record<string, Record<number, { plain: string; html?: string }>>) {
  const said: string[] = [];
  const server = net.createServer((socket) => {
    let box: (typeof boxes)[string] = {};
    let rest = '';
    socket.on('error', () => {});
    socket.write('* OK ready\r\n');
    socket.on('data', (data) => {
      rest += data;
      const lines = rest.split('\r\n');
      rest = lines.pop()!;
      for (const line of lines) {
        said.push(line);
        const [, tag, command] = /^(\S+) ((?:UID )?\S+)/.exec(line)!;
        const out: string[] = [];
        let end = 'OK done';
        const type = (kind: string, text: string) => `("TEXT" "${kind}" ("CHARSET" "UTF-8") NIL NIL "BASE64" ${base64(text).length} 1 NIL NIL NIL NIL)`;
        if (command === 'CAPABILITY') out.push('* CAPABILITY IMAP4rev1 X-GM-EXT-1 SPECIAL-USE');
        if (command === 'LOGIN' && !line.includes(WHO.pass)) end = 'NO [AUTHENTICATIONFAILED] Invalid credentials';
        if (line.endsWith('LIST "" ""')) out.push('* LIST (\\Noselect) "/" ""');
        else if (command === 'LIST') out.push('* LIST (\\HasNoChildren) "/" "INBOX"', '* LIST (\\HasNoChildren \\All) "/" "[Gmail]/All"', '* LIST (\\HasNoChildren \\Junk) "/" "[Gmail]/Spam"');
        if (command === 'EXAMINE') {
          box = boxes[/\[Gmail\]\/(\w+)/.exec(line)![1]] ?? {};
          out.push(`* ${Object.keys(box).length} EXISTS`, '* FLAGS ()', '* OK [UIDVALIDITY 1] x', '* OK [UIDNEXT 99] x');
          end = 'OK [READ-ONLY] done';
        }
        if (command === 'UID SEARCH') out.push(`* SEARCH ${Object.keys(box).join(' ')}`);
        if (command === 'UID FETCH') {
          for (const uid of /FETCH (\S+)/.exec(line)![1].split(',')) {
            const m = box[Number(uid)];
            const items = [`UID ${uid}`];
            if (line.includes('ENVELOPE')) items.push('ENVELOPE (NIL "Store review: Fetch" (("Zaneta" NIL "zaneta" "example.com")) NIL NIL NIL NIL NIL NIL "<x@example.com>")');
            if (line.includes('INTERNALDATE')) items.push(`INTERNALDATE "2${uid}-Dec-2026 10:00:00 +0000"`);
            if (line.includes('BODYSTRUCTURE')) items.push(`BODYSTRUCTURE ${m.html === undefined ? type('PLAIN', m.plain) : `(${type('PLAIN', m.plain)}${type('HTML', m.html)} "ALTERNATIVE" ("BOUNDARY" "b") NIL NIL NIL)`}`);
            for (const [, name, from] of line.matchAll(/BODY(?:\.PEEK)?\[([^\]]*)\](?:<(\d+)\.\d+>)?/g)) {
              const kind = m.html !== undefined && name.startsWith('2') ? 'html' : 'plain';
              const whole = /MIME|HEADER/.test(name) ? `Content-Type: text/${kind}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n` : base64(m[kind]!);
              const part = from ? whole.slice(Number(from)) : whole;
              items.push(`BODY[${name}]${from ? `<${from}>` : ''} {${part.length}}\r\n${part}`);
            }
            out.push(`* ${uid} FETCH (${items.join(' ')})`);
          }
        }
        socket.write([...out, `${tag} ${end}`, ''].join('\r\n'));
        if (command === 'LOGOUT') socket.end();
      }
    });
  });
  return { said, server };
}

let mailbox: ReturnType<typeof pretendMailbox>;
const start = async (boxes: Parameters<typeof pretendMailbox>[0]) => {
  mailbox = pretendMailbox(boxes);
  await new Promise<void>((done) => mailbox.server.listen(0, '127.0.0.1', done));
  return openMail({ host: '127.0.0.1', port: (mailbox.server.address() as net.AddressInfo).port, secure: false, doSTARTTLS: false });
};
afterEach(() => void mailbox.server.close());

test('reviews are read from all mail and from spam, each e-mail only once', async () => {
  const boxes = { All: { 1: { plain: 'zalomené', html }, 2: { plain: 'Něco jiného' } }, Spam: { 3: { plain: body.replace('aaaaaaaa1', 'aaaaaaaa3') } } };
  const mail = await start(boxes);
  const first = await mail.read(WHO);
  assert.deepEqual(first, {
    letters: [
      { slug: 'fetch', review, from: 'zaneta@example.com', date: '2026-12-21T10:00:00.000Z' },
      { slug: 'fetch', review: { ...review, id: 'aaaaaaaa3' }, from: 'zaneta@example.com', date: '2026-12-23T10:00:00.000Z' },
    ],
    broken: 1,
  });
  assert.ok(mailbox.said.some((l) => /UID SEARCH.*X-GM-RAW.*Store review/.test(l)));
  assert.ok(!mailbox.said.some((l) => / (SELECT|STORE|UID STORE|EXPUNGE|UID MOVE|UID COPY)/.test(l) || /BODY\[/.test(l)));
  const before = mailbox.said.filter((l) => l.includes('FETCH')).length;
  assert.deepEqual(await mail.read(WHO), first);
  assert.equal(mailbox.said.filter((l) => l.includes('FETCH')).length, before);
});

test('a refused password and a lost connection are explained', async () => {
  const mail = await start({});
  await assert.rejects(mail.read({ ...WHO, pass: 'x' }), /heslo aplikace nepřijal/);
  mailbox.server.close();
  await assert.rejects(mail.read(WHO), /Gmail se nepovedlo přečíst/);
});
