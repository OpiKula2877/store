// Reads reviews from the owner's Gmail. It only reads: nothing in the mailbox is changed, marked or deleted.
import { ImapFlow, type MessageStructureObject } from 'imapflow';
import { SUBJECT, htmlText, readMail, type Review } from '../src/lib/review.ts';
import { Told } from './inbox.ts';

export interface Account {
  user: string;
  /** An app password from Google. The normal one doesn't work here. */
  pass: string;
}
export interface Letter {
  slug: string;
  review: Review;
  /** Only the review app shows it, it never gets to the website. */
  from: string;
  date: string;
}
export interface Mail {
  /** Every review in the mailbox, the oldest first, and how many e-mails can't be read. */
  read(account: Account): Promise<{ letters: Letter[]; broken: number }>;
}

/** Reviews are short, anything bigger is something else. */
const MAX = 300_000;

const GMAIL = { host: 'imap.gmail.com', port: 993, secure: true };

/** Tests give their own server. */
export function openMail(server: { host: string; port: number; secure: boolean; doSTARTTLS?: boolean } = GMAIL): Mail {
  // An e-mail never changes, so each is downloaded only once.
  const seen = new Map<string, Letter | null>();
  let owner = '';

  return {
    async read(account) {
      if (owner !== account.user) seen.clear();
      owner = account.user;
      const client = new ImapFlow({ ...server, auth: account, logger: false, connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 60_000 });
      // Without a listener a lost connection would end the whole app.
      client.on('error', () => {});
      const here = new Set<string>();
      try {
        await client.connect();
        const boxes = await client.list();
        const special = (use: string) => boxes.find((b) => b.specialUse === use)?.path;
        // Gmail likes to put mail from strangers into spam.
        for (const box of [special('\\All') ?? 'INBOX', special('\\Junk')]) {
          if (!box) continue;
          const lock = await client.getMailboxLock(box, { readOnly: true });
          try {
            const validity = client.mailbox && client.mailbox.uidValidity;
            const found = (await client.search({ gmraw: `subject:"${SUBJECT}"` }, { uid: true })) || [];
            const key = (uid: number) => `${box} ${validity} ${uid}`;
            for (const uid of found) here.add(key(uid));
            const fresh = found.filter((uid) => !seen.has(key(uid)));
            const messages = fresh.length ? await client.fetchAll(fresh, { uid: true, envelope: true, internalDate: true, bodyStructure: true }, { uid: true }) : [];
            for (const m of messages) {
              const read = await letter(client, m.uid, m.bodyStructure);
              const from = m.envelope?.from?.[0];
              seen.set(key(m.uid), read ? { ...read, from: from?.address ?? '', date: new Date(m.internalDate ?? Date.now()).toISOString() } : null);
            }
          } finally {
            lock.release();
          }
        }
        await client.logout();
      } catch (error) {
        client.close();
        if ((error as { authenticationFailed?: boolean }).authenticationFailed) throw new Told('Gmail heslo aplikace nepřijal. Nejspíš je zrušené nebo patří k jinému účtu. Vytvoř nové.');
        throw new Told(`Gmail se nepovedlo přečíst: ${(error as Error).message}`);
      }
      const all = [...here].map((k) => seen.get(k));
      const letters = all.filter((l) => l !== null && l !== undefined).sort((a, b) => a.date.localeCompare(b.date));
      return { letters, broken: all.filter((l) => l === null).length };
    },
  };
}

async function letter(client: ImapFlow, uid: number, structure?: MessageStructureObject) {
  const parts: MessageStructureObject[] = [];
  const walk = (part?: MessageStructureObject) => {
    if (!part) return;
    parts.push(part);
    part.childNodes?.forEach(walk);
  };
  walk(structure);
  // HTML first, because long lines of plain text come broken.
  for (const type of ['text/html', 'text/plain']) {
    const part = parts.find((p) => p.type === type && p.disposition !== 'attachment');
    if (!part || (part.size ?? 0) > MAX) continue;
    const { content } = await client.download(String(uid), part.part ?? '1', { uid: true, maxBytes: MAX });
    if (!content) continue;
    const chunks: Buffer[] = [];
    for await (const chunk of content) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    const read = type === 'text/html' ? readMail(htmlText(text)) : readMail(text, true);
    if (read) return read;
  }
  return undefined;
}
