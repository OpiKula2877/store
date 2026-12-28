// Turns an approved submission into files of the store: src/content/apps/<slug>, and for a new author
// a line in developers.json with their picture. Everything is prepared first, so a failure leaves nothing half done.
import fs from 'node:fs';
import path from 'node:path';
import { Document, Scalar, parseDocument, type ToStringOptions } from 'yaml';
import { FEATURES, GENRES, PLATFORM_LABELS, TYPES, type Label } from '../src/data/taxonomy.ts';
import { checkSubmission, pictureKind, slugOf, type Both, type NewVersion, type Submission } from '../src/lib/submission.ts';

export interface Author {
  id: number;
  login: string;
  name: string;
}
export interface Sent {
  id: string;
  slug: string;
  update: boolean;
  created: number;
  user: Author;
  data: Submission;
}
type People = Record<string, { name: string; github: string; id: number }>;
export type GetPicture = (id: string) => Promise<Uint8Array>;

export const STYLE: ToStringOptions = { lineWidth: 0, defaultStringType: 'QUOTE_SINGLE', defaultKeyType: 'PLAIN' };
const read = (file: string) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const filled = (b: Both): Both => ({ en: b.en || b.cs, cs: b.cs || b.en });

export const folders = (repo: string) => ({
  apps: path.join(repo, 'src/content/apps'),
  people: path.join(repo, 'src/data/developers.json'),
  pictures: path.join(repo, 'src/assets/developers'),
});

export const people = (repo: string): People => JSON.parse(read(folders(repo).people));

function split(file: string) {
  const parts = /^---\n([\s\S]*?\n)---\n?([\s\S]*)$/.exec(read(file));
  if (!parts) throw new Error(`Soubor ${file} nemá hlavičku mezi ---.`);
  return { head: parseDocument(parts[1]), body: parts[2].trim() };
}

/** What the store has now, in the same shape as a submission. The window shows what an update changes. */
export function current(repo: string, slug: string) {
  const folder = path.join(folders(repo).apps, slug);
  if (slug !== slugOf(slug) || !fs.existsSync(path.join(folder, 'index.md'))) return undefined;
  const { head, body } = split(path.join(folder, 'index.md'));
  const czech = path.join(folder, 'index.cs.md');
  const files = fs.readdirSync(folder);
  return {
    ...(head.toJS() as Omit<Submission, 'about' | 'icon' | 'shots'> & { developers: string[] }),
    about: { en: body, cs: fs.existsSync(czech) ? read(czech).trim() : '' },
    icon: files.find((f) => /^icon\.(png|jpe?g|webp)$/.test(f)) ?? '',
    shots: files.filter((f) => /^\d+.*\.(png|jpe?g|webp)$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
  };
}

/** Three short phrases for the posters that stand in for missing screenshots. */
function highlights(data: Submission) {
  const labels: Label[] = [TYPES[data.type], ...data.genres.map((g) => GENRES[g]), ...data.features.map((f) => FEATURES[f]), ...(data.version?.files ?? []).map((f) => PLATFORM_LABELS[f.platform]), { en: 'Free', cs: 'Zdarma' }, { en: 'New', cs: 'Novinka' }];
  const three = labels.filter((l, i) => labels.findIndex((o) => o.en === l.en || o.cs === l.cs) === i).slice(0, 3);
  return { en: three.map((l) => l.en), cs: three.map((l) => l.cs) };
}

const plain = (text: string) => {
  const scalar = new Scalar(text);
  scalar.type = 'PLAIN';
  return scalar;
};
export const block = (text: string) => {
  const scalar = new Scalar(text);
  if (text.includes('\n')) scalar.type = 'BLOCK_LITERAL';
  return scalar;
};
function inline(doc: Document, value: unknown) {
  const node = doc.createNode(value) as { flow?: boolean };
  node.flow = true;
  return node;
}

function setHead(doc: Document, data: Submission) {
  doc.set('name', data.name);
  doc.set('type', plain(data.type));
  doc.set('color', data.color);
  doc.set('tagline', doc.createNode(filled(data.tagline)));
  for (const key of ['genres', 'features'] as const) {
    const list = inline(doc, data[key].map(plain));
    doc.set(key, list);
  }
  if (data.repo) doc.set('repo', plain(data.repo));
  else doc.delete('repo');
}

function versionNode(doc: Document, v: NewVersion, today: string) {
  const notes = v.notes.en || v.notes.cs ? filled(v.notes) : undefined;
  const node = doc.createNode({
    version: v.version,
    date: plain(today),
    ...(v.prerelease ? { prerelease: true } : {}),
    files: v.files.map((f) => inline(doc, { platform: plain(f.platform), url: f.url, ...(f.sizeMB ? { sizeMB: f.sizeMB } : {}) })),
    ...(notes ? { notes: { en: block(notes.en), cs: block(notes.cs) } } : {}),
  });
  return node;
}

/** Puts new versions, the newest first, above those the app has. */
export function addVersions(repo: string, slug: string, added: (NewVersion & { date: string })[]) {
  const file = path.join(folders(repo).apps, slug, 'versions.yml');
  const doc = parseDocument(read(file));
  (doc.get('versions') as { items: unknown[] }).items.unshift(...added.map((v) => versionNode(doc, v, v.date)));
  fs.writeFileSync(file, doc.toString(STYLE));
}

export async function writeSubmission(repo: string, sent: Sent, getPicture: GetPicture, getAvatar: (id: number) => Promise<Uint8Array>, today = new Date().toISOString().slice(0, 10)) {
  const at = folders(repo);
  const { data, problems } = checkSubmission(sent.data);
  if (Object.keys(problems).length) throw new Error(`Údaje neprošly kontrolou: ${Object.entries(problems).map(([k, v]) => `${k} (${v})`).join(', ')}`);
  const slug = data.slug ?? slugOf(data.name);
  if (slug !== sent.slug || !!data.slug !== sent.update) throw new Error('Údaje nesedí k aplikaci, ke které byly poslané.');
  const folder = path.join(at.apps, slug);

  // Who it belongs to
  const known = people(repo);
  let author = Object.keys(known).find((k) => known[k].id === sent.user.id);
  const isNewAuthor = !author;
  if (!author) {
    author = slugOf(sent.user.login);
    if (!author || known[author]) author = `${author}-${sent.user.id}`;
    known[author] = { name: sent.user.name, github: sent.user.login, id: sent.user.id };
  }

  const now = current(repo, slug);
  if (sent.update && !now) throw new Error(`Aplikace ${slug} v obchodě není, takže ji nejde aktualizovat.`);
  if (now && !now.developers.includes(author)) throw new Error(`Aplikace ${slug} patří někomu jinému.`);

  // Pictures, all of them in memory before anything is written
  const picture = async (id: string, name: string) => {
    if (id.startsWith('keep:')) {
      const file = id.slice(5);
      if (!now || (file !== now.icon && !now.shots.includes(file))) throw new Error(`Obrázek ${file} v obchodě není.`);
      return { name: `${name}.${file.split('.').pop()}`, bytes: new Uint8Array(fs.readFileSync(path.join(folder, file))) };
    }
    const bytes = await getPicture(id);
    const kind = pictureKind(bytes);
    if (!kind) throw new Error('Jeden ze souborů není obrázek.');
    return { name: `${name}.${kind}`, bytes };
  };
  const pictures = await Promise.all([picture(data.icon, 'icon'), ...data.shots.map((s, i) => picture(s, String(i + 1)))]);
  let avatar: { name: string; bytes: Uint8Array } | undefined;
  if (isNewAuthor) {
    const bytes = await getAvatar(sent.user.id);
    const kind = pictureKind(bytes);
    // An animated picture can't be used, so the icon stands in.
    avatar = kind ? { name: `${author}.${kind}`, bytes } : { name: `${author}.${pictures[0].name.split('.').pop()}`, bytes: pictures[0].bytes };
  }

  // Texts
  let head: Document;
  if (now && sent.update) {
    head = split(path.join(folder, 'index.md')).head;
    setHead(head, data);
  } else {
    head = new Document({});
    head.set('name', data.name);
    head.set('type', plain(data.type));
    head.set('developers', inline(head, [plain(author)]));
    setHead(head, data);
    head.delete('repo');
    const phrases = highlights(data);
    head.set('highlights', head.createNode({ en: inline(head, phrases.en), cs: inline(head, phrases.cs) }));
    if (data.repo) head.set('repo', plain(data.repo));
  }
  const about = filled(data.about);
  const versionsFile = path.join(folder, 'versions.yml');
  let versions: Document | undefined;
  if (data.version) {
    if (sent.update) {
      versions = parseDocument(read(versionsFile));
      const list = versions.get('versions') as { items: { get(k: string): unknown }[] };
      if (list.items.some((i) => String(i.get('version')) === data.version!.version)) throw new Error(`Verze ${data.version.version} už v obchodě je.`);
      list.items.unshift(versionNode(versions, data.version, today) as never);
    } else {
      versions = new Document({ versions: [] });
      (versions.get('versions') as { items: unknown[]; flow?: boolean }).items.push(versionNode(versions, data.version, today));
      (versions.get('versions') as { flow?: boolean }).flow = false;
    }
  }

  // Writing
  fs.mkdirSync(folder, { recursive: true });
  for (const old of [now?.icon, ...(now?.shots ?? [])]) if (old) fs.rmSync(path.join(folder, old));
  for (const p of pictures) fs.writeFileSync(path.join(folder, p.name), p.bytes);
  fs.writeFileSync(path.join(folder, 'index.md'), `---\n${head.toString({ ...STYLE, flowCollectionPadding: false })}---\n\n${about.en}\n`);
  fs.writeFileSync(path.join(folder, 'index.cs.md'), `${about.cs}\n`);
  if (versions) fs.writeFileSync(versionsFile, versions.toString(STYLE));
  if (avatar) {
    fs.writeFileSync(path.join(at.pictures, avatar.name), avatar.bytes);
    const lines = Object.entries(known).map(([k, p]) => `  ${JSON.stringify(k)}: { "name": ${JSON.stringify(p.name)}, "github": ${JSON.stringify(p.github)}, "id": ${p.id} }`);
    fs.writeFileSync(at.people, `{\n${lines.join(',\n')}\n}\n`);
  }
  return { slug, folder };
}
