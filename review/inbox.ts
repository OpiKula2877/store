// Submissions are issues in the store's repository with a ZIP from the form attached.
// The repository is public, so reading them needs no sign-in. GitHub says who wrote each of them.
import { DATA_FILE, MARK, checkSubmission, pictureKind, slugOf } from '../src/lib/submission.ts';
import { unzip } from './unzip.ts';
import { current, people, type Sent } from './writer.ts';

/** An issue that can't be approved, and why. */
export interface Broken {
  id: string;
  number: number;
  url: string;
  title: string;
  login: string;
  created: number;
  problem: string;
}
export type Entry = (Sent & { number: number; url: string }) | Broken;
interface Issue {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  comments: number;
  comments_url: string;
  user: { id: number; login: string } | null;
  pull_request?: unknown;
}

export class Told extends Error {}
const MOST_ZIP = 26_000_000;
const MOST_ISSUES = 25;

export function openInbox(store: string, repo: string, get: typeof fetch = fetch) {
  const ZIP = new RegExp(`https://github\\.com/(?:user-attachments|${store})/files/(\\d+)/[\\w.-]+\\.zip`, 'gi');
  /** Attachments never change, so each is downloaded once. */
  const zips = new Map<string, Promise<Map<string, Uint8Array>>>();
  const comments = new Map<string, Promise<string>>();

  async function api(url: string) {
    const response = await get(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'opikula-store-review' }, signal: AbortSignal.timeout(20_000) }).catch(() => {
      throw new Told('GitHub neodpovídá. Zkontroluj internet a zkus to znovu.');
    });
    if (response.status === 403 || response.status === 429) {
      const reset = Number(response.headers.get('x-ratelimit-reset'));
      throw new Told(`GitHub dovolí jen 60 dotazů za hodinu. Zkus to znovu${reset ? ` v ${new Date(reset * 1000).toLocaleTimeString('cs', { timeStyle: 'short' })}` : ' později'}.`);
    }
    if (!response.ok) throw new Told(`GitHub odpověděl chybou ${response.status}.`);
    return response.json();
  }

  async function download(url: string) {
    const response = await get(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok || !response.body) throw new Error(`Zip nejde stáhnout (${response.status}).`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      if ((size += part.length) > MOST_ZIP) throw new Error('Zip je moc velký.');
      parts.push(part);
    }
    return unzip(Buffer.concat(parts));
  }
  /** Failures aren't kept, so the next look tries again. */
  function once<T>(kept: Map<string, Promise<T>>, key: string, make: () => Promise<T>) {
    const result = kept.get(key) ?? make();
    kept.set(key, result);
    result.catch(() => kept.delete(key));
    return result;
  }

  async function read(issue: Issue): Promise<Entry | undefined> {
    const user = issue.user;
    if (!user) return undefined;
    let text = issue.body ?? '';
    if (!text.includes(MARK) && !text.match(ZIP)) return undefined;
    // A corrected ZIP can come in a comment, but only from the one who opened the issue.
    if (issue.comments) {
      text += await once(comments, `${issue.number} ${issue.updated_at}`, async () =>
        ((await api(`${issue.comments_url}?per_page=100`)) as Issue[])
          .filter((c) => c.user?.id === user.id)
          .map((c) => `\n${c.body ?? ''}`)
          .join(''),
      );
    }
    const zip = [...text.matchAll(ZIP)].pop();
    const about = { id: `${issue.number}-${zip?.[1] ?? 0}`, number: issue.number, url: issue.html_url, created: Date.parse(issue.created_at) };
    const broken = (problem: string): Broken => ({ ...about, title: issue.title, login: user.login, problem });
    if (!zip) return broken('V issue chybí zip z formuláře.');
    try {
      const files = await once(zips, zip[0], () => download(zip[0]));
      const { data, problems } = checkSubmission(JSON.parse(Buffer.from(files.get(DATA_FILE) ?? '').toString('utf8') || 'null'));
      if (Object.keys(problems).length) return broken(`Údaje neprošly kontrolou: ${Object.entries(problems).map(([k, v]) => `${k} (${v})`).join(', ')}`);
      for (const id of [data.icon, ...data.shots]) if (!id.startsWith('keep:') && !pictureKind(find(files, id) ?? new Uint8Array())) return broken('V zipu chybí některý z obrázků, nebo to není obrázek.');
      const slug = data.slug ?? slugOf(data.name);
      const now = current(repo, slug);
      if (data.slug && !now) return broken(`Aplikace ${slug} v obchodě není, takže ji nejde aktualizovat.`);
      const known = people(repo);
      if (now && !now.developers.some((d) => known[d]?.id === user.id)) return broken(data.slug ? `Aplikaci ${slug} chce aktualizovat někdo, kdo není její autor.` : `Aplikace ${slug} už v obchodě je a patří někomu jinému.`);
      // The account name, not the one from the profile, because anybody can call themselves anything there.
      return { ...about, slug, update: !!data.slug, user: { id: user.id, login: user.login, name: user.login }, data };
    } catch (error) {
      return broken(error instanceof SyntaxError ? 'Soubor s údaji v zipu nejde přečíst.' : (error as Error).message);
    }
  }
  const find = (files: Map<string, Uint8Array>, id: string) => files.get([...files.keys()].find((name) => name.replace(/\.\w+$/, '') === id) ?? '');

  return {
    async load() {
      const issues = ((await api(`https://api.github.com/repos/${store}/issues?state=open&sort=created&direction=asc&per_page=100`)) as Issue[]).filter((i) => !i.pull_request);
      const entries: Entry[] = [];
      for (let i = 0; i < issues.length && entries.length < MOST_ISSUES; i += 5) entries.push(...(await Promise.all(issues.slice(i, i + 5).map(read))).filter((e) => e !== undefined));
      return { entries, open: issues.map((i) => i.number) };
    },
    /** A picture from the ZIP of a submission that was loaded. */
    async picture(id: string) {
      for (const files of zips.values()) {
        const bytes = find(await files.catch(() => new Map()), id);
        if (bytes) return bytes;
      }
      throw new Told('Obrázek v zipu není.');
    },
  };
}
