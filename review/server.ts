// The inside of the review app: a small server only this computer can reach. The window shows its page.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { FEATURES, GENRES, PLATFORM_LABELS, TYPES } from '../src/data/taxonomy.ts';
import { pictureKind } from '../src/lib/submission.ts';
import { SITE } from '../src/site.ts';
import { askClaude, claudeState, type Ask } from './claude.ts';
import { openApi, type Api } from './github.ts';
import { Told, openInbox, type Entry } from './inbox.ts';
import { openMail, type Account, type Mail } from './mail.ts';
import { openReviews, type Kept } from './reviews.ts';
import { openStore } from './store.ts';
import { current, writeSubmission } from './writer.ts';

const run = promisify(execFile);
const PAGE = path.join(import.meta.dirname, 'public');
const FILES: Record<string, string> = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css' };
const KINDS: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/** An approved submission. Its issue stays open until the commit that closes it is pushed. */
export interface Approved {
  id: string;
  number: number;
  url: string;
  slug: string;
  name: string;
  update: boolean;
}
export interface Options {
  repo: string;
  /** Opens a folder. */
  reveal: (folder: string) => void;
  /** Where approved submissions are remembered. */
  memory: { load(): Approved[]; save(approved: Approved[]): void };
  avatar?: (id: number) => Promise<Uint8Array>;
  /** Tests give their own GitHub. */
  fetch?: typeof fetch;
  api?: Api;
  ask?: Ask;
  claude?: typeof claudeState;
  build?: () => Promise<void>;
  /** Opens a window where the owner signs in to Claude. */
  signIn?: () => void;
  /** The mailbox with reviews, its password and what was deleted. Tests give their own. */
  mail?: Mail;
  account?: Kept<Account>;
  deleted?: Kept<string[]>;
}

/** Lasts until the app is closed. */
function forNow<T>(): Kept<T> {
  let value: T | undefined;
  return { load: () => value, save: (v) => (value = v) };
}

export async function startReview(options: Options) {
  const { repo, memory } = options;
  const get = options.fetch ?? fetch;
  const inbox = openInbox(SITE.repo, repo, get);
  const secret = randomBytes(24).toString('hex');
  let origin = '';
  let known: Entry[] = [];
  let busy = false;

  const avatar =
    options.avatar ??
    (async (id: number) => {
      const response = await get(`https://avatars.githubusercontent.com/u/${id}?s=256&v=4`, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Told(`Profilový obrázek nejde stáhnout (${response.status}).`);
      return new Uint8Array(await response.arrayBuffer());
    });

  const astro = path.join(repo, 'node_modules/astro/bin/astro.mjs');
  const node = process.versions.electron ? 'node' : process.execPath;
  /** Astro checks the new files with the same rules as when it builds the website. */
  async function sync(slug: string) {
    if (!fs.existsSync(astro)) return;
    await run(node, [astro, 'sync'], { cwd: repo, timeout: 60_000, windowsHide: true }).catch((error) => {
      throw new Told(`Web nepřijal soubory aplikace ${slug}:\n${String(error.stderr || error.message).slice(0, 800)}`);
    });
  }
  const build =
    options.build ??
    (async () => {
      await run(node, [astro, 'build'], { cwd: repo, timeout: 600_000, windowsHide: true, maxBuffer: 50_000_000 }).catch((error) => {
        throw new Told(`Web se nepovedlo sestavit, takže se nic neodeslalo:\n${String(error.stderr || error.message).slice(-1200)}`);
      });
    });
  const store = openStore({ repo, api: options.api ?? openApi(get), fetch: get, ask: options.ask ?? askClaude, avatar, sync, build });
  const reviews = openReviews({ repo, mail: options.mail ?? openMail(), account: options.account ?? forNow(), deleted: options.deleted ?? forNow() });

  /** What waits for a commit in the store's content. */
  async function changed() {
    try {
      const { stdout } = await run('git', ['status', '--porcelain', '-uall', '--', 'src/content/apps'], { cwd: repo });
      return [...new Set([...stdout.matchAll(/src\/content\/apps\/([\w-]+)\//g)].map((m) => m[1]))];
    } catch {
      return [];
    }
  }

  /** Issues from GitHub without those approved already. */
  async function waiting() {
    const { entries, open } = await inbox.load();
    const approved = memory.load().filter((a) => open.includes(a.number));
    memory.save(approved);
    return entries.filter((e) => !approved.some((a) => a.id === e.id));
  }

  /** Lines of the commit that close the issues. */
  const closing = (apps: string[]) => memory.load().filter((a) => apps.includes(a.slug)).map((a) => ({ slug: a.slug, line: `${a.update ? 'Update' : 'Add'} ${a.name} (closes #${a.number})` }));

  async function state() {
    let problem: string | undefined;
    try {
      known = await waiting();
    } catch (error) {
      if (!(error instanceof Told)) throw error;
      problem = error.message;
    }
    const apps = await changed();
    const approved = memory.load();
    return {
      problem,
      changed: apps,
      removed: apps.filter((slug) => !current(repo, slug)),
      // What the commit should say, so that GitHub closes the issues by itself
      commit: closing(apps).map((a) => a.line).join('\n'),
      ahead: await store.ahead(),
      unclosed: approved.filter((a) => !apps.includes(a.slug)),
      submissions: known.map((s) => ('data' in s ? { ...s, now: s.update ? current(repo, s.slug) : undefined } : s)),
      labels: { type: TYPES, genres: GENRES, features: FEATURES, platforms: PLATFORM_LABELS },
    };
  }

  async function approve(id: string) {
    const sent = known.find((s) => s.id === id);
    if (!sent || !('data' in sent)) throw new Told('Tahle žádost v seznamu není. Načti ho znovu.');
    // The author may have replaced or closed it since the list was loaded, and then it isn't what the owner looked at.
    if (!(await waiting()).some((s) => s.id === id)) throw new Told('Žádost se mezitím změnila nebo zavřela. Načti seznam a podívej se na ni.');
    // A new app may be approved again before its commit. Later it would overwrite what is in the store.
    if (!sent.update && current(repo, sent.slug) && !(await changed()).includes(sent.slug)) throw new Told(`Aplikace ${sent.slug} už v obchodě je. Autor ji má poslat jako aktualizaci.`);
    const { slug } = await writeSubmission(repo, sent, inbox.picture, avatar);
    await sync(slug);
    memory.save([...memory.load().filter((a) => a.number !== sent.number), { id, number: sent.number, url: sent.url, slug, name: sent.data.name, update: sent.update }]);
    known = known.filter((s) => s.id !== id);
    return { slug };
  }

  async function body(request: http.IncomingMessage) {
    let text = '';
    for await (const part of request) {
      text += part;
      if (text.length > 100_000) throw new Told('Moc dlouhé.');
    }
    return JSON.parse(text || '{}') as Record<string, unknown>;
  }

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', origin);
    const answer = (status: number, content: string | Uint8Array, kind: string, more: http.OutgoingHttpHeaders = {}) =>
      response
        .writeHead(status, {
          'Content-Type': kind,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          'Referrer-Policy': 'no-referrer',
          ...more,
        })
        .end(content);
    const json = (value: unknown, status = 200) => answer(status, JSON.stringify(value), 'application/json');
    try {
      // A website can't pretend to be this computer under another name.
      if (`http://${request.headers.host}` !== origin) return answer(403, '', 'text/plain');
      if (url.pathname === '/' && url.searchParams.get('key') === secret) {
        return response.writeHead(302, { Location: '/', 'Set-Cookie': `review=${secret}; HttpOnly; SameSite=Strict; Path=/` }).end();
      }
      if (!(request.headers.cookie ?? '').split('; ').includes(`review=${secret}`)) return answer(403, '', 'text/plain');
      if (request.method === 'GET') {
        const file = FILES[url.pathname];
        if (file) return answer(200, fs.readFileSync(path.join(PAGE, file)), KINDS[file.split('.').pop()!]);
        if (url.pathname === '/api/state') return json(await state());
        if (url.pathname === '/api/apps') {
          const [apps, claude] = await Promise.all([store.look(), (options.claude ?? claudeState)()]);
          return json({ apps, claude });
        }
        if (url.pathname === '/api/reviews') return json(await reviews.load());
        if (url.pathname === '/api/picture') {
          const id = url.searchParams.get('id') ?? '';
          const slug = url.searchParams.get('slug') ?? '';
          if (!id.startsWith('keep:')) {
            const bytes = store.picture(id) ?? (await inbox.picture(id));
            return answer(200, bytes, KINDS[pictureKind(bytes) ?? ''] ?? 'application/octet-stream');
          }
          const now = current(repo, slug);
          const name = id.slice(5);
          if (!now || (name !== now.icon && !now.shots.includes(name))) return answer(404, '', 'text/plain');
          return answer(200, fs.readFileSync(path.join(repo, 'src/content/apps', slug, name)), KINDS[name.split('.').pop()!]);
        }
        return answer(404, '', 'text/plain');
      }
      if (request.method !== 'POST' || request.headers.origin !== origin) return answer(403, '', 'text/plain');
      const sent = await body(request);
      if (url.pathname === '/api/open') {
        const slug = String(sent.slug);
        if (!current(repo, slug)) throw new Told('Tahle složka neexistuje.');
        options.reveal(path.join(repo, 'src/content/apps', slug));
        return json({});
      }
      if (url.pathname === '/api/sign-in') {
        options.signIn?.();
        return json({});
      }
      const work: Record<string, () => Promise<unknown>> = {
        '/api/approve': () => approve(String(sent.id)),
        '/api/update': () => store.update(String(sent.slug)),
        '/api/draft': () => store.draft(String(sent.link)),
        '/api/add': () => store.add(String(sent.id), sent.data),
        '/api/remove': async () => store.remove(String(sent.slug)),
        '/api/restore': () => store.restore(String(sent.slug)),
        '/api/connect': () => reviews.connect(String(sent.password)),
        '/api/disconnect': async () => reviews.disconnect(),
        '/api/save-review': async () => reviews.save(String(sent.slug), (sent.review ?? {}) as Record<string, unknown>),
        '/api/delete-review': async () => reviews.remove(String(sent.slug), String(sent.id)),
        '/api/publish': async () => store.publish(closing(await changed())),
      };
      if (Object.hasOwn(work, url.pathname)) {
        if (busy) throw new Told('Počkej, ještě se dokončuje předchozí práce.');
        busy = true;
        try {
          return json(await work[url.pathname]());
        } finally {
          busy = false;
        }
      }
      return answer(404, '', 'text/plain');
    } catch (error) {
      if (!(error instanceof Told)) console.error(error);
      if (!response.headersSent) json({ problem: (error as Error).message }, 400);
    }
  });
  await new Promise<void>((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    url: `${origin}/?key=${secret}`,
    origin,
    stop: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
