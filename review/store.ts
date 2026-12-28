// Fills the store from GitHub: new versions of apps that are in it, new apps from a link, and the commit with a push.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { parse } from 'yaml';
import { LIMITS, checkSubmission, slugOf, type Both, type NewVersion, type Submission } from '../src/lib/submission.ts';
import { ABOUT, NOTES, NoClaude, type Ask } from './claude.ts';
import { clean, iconUrls, newer, pictureFrom, readRelease, repoOf, shotUrls, type Api, type Found, type Release } from './github.ts';
import { Told } from './inbox.ts';
import { addVersions, current, folders, people, writeSubmission } from './writer.ts';

const run = promisify(execFile);
const PATHS = ['src/content/apps', 'src/data/developers.json', 'src/assets/developers'];

const FIELDS: Record<string, string> = { name: 'Název', tagline: 'Popisek', about: 'Popis', type: 'Typ', genres: 'Žánry', features: 'Štítky', color: 'Barva', repo: 'Odkaz na repo', icon: 'Ikona', shots: 'Obrázky', version: 'Verze', files: 'Soubory', notes: 'Novinky', platform: 'systém', url: 'odkaz', sizeMB: 'velikost' };
const WRONG: Record<string, string> = { missing: 'chybí', tooLong: 'je moc dlouhé', tooMany: 'je jich moc', badName: 'musí obsahovat písmena nebo číslice', badChoice: 'tuhle možnost obchod nezná', badColor: 'není barva', badUrl: 'není odkaz začínající https', badVersion: 'má špatný tvar', badSize: 'není číslo', badPicture: 'není v pořádku', html: 'nesmí obsahovat HTML', badLink: 'smí mít jen celé odkazy začínající https, bez obrázků', noVersion: 'chybí' };
function explain(problems: Record<string, string>) {
  return Object.entries(problems)
    .map(([field, wrong]) => {
      const parts = field.split('.').map((p) => (p === 'en' ? 'anglicky' : p === 'cs' ? 'česky' : /^\d+$/.test(p) ? `${Number(p) + 1}.` : (FIELDS[p] ?? p)));
      return `${[...new Set(parts)].join(' ')}: ${WRONG[wrong] ?? wrong}`;
    })
    .join('\n');
}

export interface StoreOptions {
  repo: string;
  api: Api;
  fetch: typeof fetch;
  ask: Ask;
  avatar: (id: number) => Promise<Uint8Array>;
  /** Checks that Astro takes the changed files. */
  sync: (slug: string) => Promise<void>;
  /** Builds the whole website. */
  build: () => Promise<void>;
}
interface Draft {
  owner: { id: number; login: string; name: string };
  date: string;
  pictures: Map<string, Uint8Array>;
}

export function openStore({ repo, api, fetch: get, ask, avatar, sync, build }: StoreOptions) {
  const drafts = new Map<string, Draft>();
  const git = async (...args: string[]) => {
    try {
      return (await run('git', args, { cwd: repo, windowsHide: true, timeout: 120_000, maxBuffer: 20_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })).stdout;
    } catch (error) {
      const e = error as { stderr?: string; stdout?: string; message: string };
      throw new Told(`Git: ${(e.stderr || e.stdout || e.message).trim().slice(0, 600)}`);
    }
  };
  const versionsOf = (slug: string) => parse(fs.readFileSync(path.join(folders(repo).apps, slug, 'versions.yml'), 'utf8')).versions as (NewVersion & { date: string })[];
  const slugs = () => fs.readdirSync(folders(repo).apps).filter((s) => current(repo, s));

  async function releases(name: string) {
    return ((await api(`repos/${name}/releases?per_page=30`)) as Release[] | undefined) ?? [];
  }
  /** Why the texts aren't from Claude, for the owner to read. */
  const excuse = (error: unknown) => `${(error as Error).message}${error instanceof NoClaude ? '' : ' Zkus to později.'}`;

  async function look(slug: string) {
    const app = current(repo, slug)!;
    const known = versionsOf(slug);
    const about = { slug, name: app.name, icon: app.icon, version: known[0].version, by: app.developers.map((d) => people(repo)[d]?.name ?? d).join(', ') };
    const name = repoOf(app.repo);
    if (!name) return { ...about, state: 'manual', why: 'nemá repo na GitHubu' };
    try {
      const all = await releases(name);
      if (!all.some((r) => !r.draft)) return { ...about, state: 'manual', why: 'nemá na GitHubu vydání' };
      const next = newer(all, known).map((v) => v.version);
      return { ...about, state: next.length ? 'new' : 'current', next };
    } catch (error) {
      return { ...about, state: 'failed', why: (error as Error).message };
    }
  }

  async function update(slug: string) {
    const app = slugs().includes(slug) ? current(repo, slug)! : undefined;
    const name = repoOf(app?.repo);
    if (!app || !name) throw new Told('Tuhle aplikaci z GitHubu aktualizovat nejde.');
    const found = newer(await releases(name), versionsOf(slug));
    if (!found.length) return { slug, versions: [] };

    let warning: string | undefined;
    let texts = new Map<string, Both>();
    if (found.some((v) => v.notes.trim())) {
      try {
        const said = (await ask(NOTES.task, { app: app.name, versions: found.map((v) => ({ version: v.version, notes: v.notes.slice(0, 12_000) })) }, NOTES.schema)) as { versions: (Both & { version: string })[] };
        texts = new Map(said.versions.map((v) => [v.version, { en: clean(v.en, LIMITS.notes), cs: clean(v.cs, LIMITS.notes) }]));
      } catch (error) {
        warning = `Novinky zůstaly v původním jazyce. ${excuse(error)}`;
      }
    }
    const versions = found.map((v) => {
      const plain = clean(v.notes, LIMITS.notes);
      const version = { version: v.version, prerelease: v.prerelease, files: v.files.map(({ platform, url, sizeMB }) => ({ platform, url, sizeMB })), notes: texts.get(v.version) ?? { en: plain, cs: plain } };
      const { data, problems } = checkSubmission({ ...app, slug, icon: `keep:${app.icon}`, shots: app.shots.map((s) => `keep:${s}`), version });
      const wrong = Object.fromEntries(Object.entries(problems).filter(([k]) => k.startsWith('version')));
      if (Object.keys(wrong).length) throw new Told(`Verzi ${v.version} nejde přidat.\n${explain(wrong)}`);
      return { ...data.version!, date: v.date };
    });
    const file = path.join(folders(repo).apps, slug, 'versions.yml');
    const before = fs.readFileSync(file);
    addVersions(repo, slug, versions);
    try {
      await sync(slug);
    } catch (error) {
      fs.writeFileSync(file, before);
      throw error;
    }
    return { slug, versions: versions.map((v) => v.version), warning };
  }

  /** Everything that can be found out about an app from a link to its repository. Nothing is written yet. */
  async function draft(link: string) {
    const name = repoOf(link);
    if (!name) throw new Told('Tohle není odkaz na repo na GitHubu. Má vypadat třeba takhle: https://github.com/OpiKula2877/Fetch');
    const about = (await api(`repos/${name}`)) as { full_name: string; name: string; description: string | null; html_url: string; private: boolean; default_branch: string; topics?: string[]; owner: { id: number; login: string; avatar_url: string } } | undefined;
    if (!about) throw new Told('Tohle repo na GitHubu není, nebo je soukromé.');
    if (about.private) throw new Told('Tohle repo je soukromé, takže by si z něj nikdo nic nestáhl.');
    const already = slugs().find((s) => repoOf(current(repo, s)!.repo)?.toLowerCase() === about.full_name.toLowerCase());
    if (already) throw new Told(`Tahle aplikace už v obchodě je jako ${current(repo, already)!.name}. Novou verzi přidáš v seznamu aplikací.`);

    const branch = about.default_branch;
    const raw = `https://raw.githubusercontent.com/${about.full_name}/${branch.split('/').map(encodeURIComponent).join('/')}/`;
    const [all, readme, files] = await Promise.all([
      releases(about.full_name),
      api(`repos/${about.full_name}/readme`) as Promise<{ content: string; path: string } | undefined>,
      (api(`repos/${about.full_name}/git/trees/${encodeURIComponent(branch)}?recursive=1`) as Promise<{ tree: { path: string; type: string; size?: number }[] } | undefined>).catch(() => undefined),
    ]);
    const text = readme ? Buffer.from(readme.content, 'base64').toString('utf8') : '';
    const tree = (files?.tree ?? []).filter((f) => f.type === 'blob');
    const ready = all.filter((r) => !r.draft && r.published_at).sort((a, b) => Number(a.prerelease) - Number(b.prerelease) || b.published_at.localeCompare(a.published_at));
    const today = new Date().toISOString().slice(0, 10);
    const warnings: string[] = [];
    let version: Found | undefined = ready.map(readRelease).find((v) => v.files.length);
    if (!version) {
      version = { version: '1.0.0', date: today, prerelease: false, notes: '', files: [{ name: 'zdrojový kód', url: `https://github.com/${about.full_name}/archive/refs/heads/${branch}.zip` }] };
      warnings.push('Repo nemá vydání se soubory, takže se bude stahovat zdrojový kód. Zkontroluj verzi a vyber systém.');
    }

    const pictures = new Map<string, Uint8Array>();
    const keep = (bytes: Uint8Array) => {
      const id = randomUUID();
      pictures.set(id, bytes);
      return id;
    };
    const load = async <T>(urls: string[], make: (bytes: Uint8Array) => Promise<T | undefined>) =>
      (await Promise.all(urls.map((url) => pictureFrom(url, get).then(make).catch(() => undefined)))).filter((p) => p !== undefined);
    const [writing, icons, shots] = await Promise.all([
      ask(ABOUT.task, { repository: about.full_name, description: about.description, topics: about.topics, readme: text.slice(0, 20_000), version: version.version, files: version.files.map((f) => f.name), notes: version.notes.slice(0, 8_000) }, ABOUT.schema).catch((error) => {
        warnings.push(`Texty nejsou od Claude, uprav je a vyber žánr. ${excuse(error)}`);
        return undefined;
      }) as Promise<(Pick<Submission, 'name' | 'tagline' | 'about' | 'type' | 'genres' | 'features'> & { notes: Both }) | undefined>,
      load([...iconUrls(tree, raw), about.owner.avatar_url], (b) => shrinkIcon(repo, b)),
      load(shotUrls(text, readme?.path ?? 'README.md', tree, raw), (b) => shrinkShot(repo, b)),
    ]);
    if (!icons.length) throw new Told('Nepovedlo se stáhnout žádnou ikonu. Zkus to znovu.');

    const pair = (value: string) => ({ en: value, cs: value });
    const cleaned = (b: Both, max: number) => ({ en: clean(b.en, max), cs: clean(b.cs, max) });
    const words = (value: string, max: number) => clean(value, 5000).replace(/\s+/g, ' ').slice(0, max).trim();
    // The part before the first heading says what it is, unless it's only badges.
    const [intro, ...rest] = clean(text.replace(/^#\s.*$/m, ''), 20_000).split(/\n(?=## )/);
    const plainAbout = clean(intro.length > 80 || !rest.length ? intro : `${intro}\n${rest[0]}`, 1500) || about.description || '';
    const first = (/^[^\n]*?[.!?](?=\s|$)/.exec(plainAbout)?.[0] ?? '').replace(/\.$/, '');
    const iconIds = icons.map((i) => ({ id: keep(i.bytes), color: i.color }));
    const id = randomUUID();
    // Only the last one is kept, the others were left without adding.
    drafts.clear();
    drafts.set(id, { owner: { id: about.owner.id, login: about.owner.login, name: about.owner.login }, date: version.date, pictures });
    const shotIds = shots.map(keep);
    return {
      id,
      owner: about.owner.login,
      warnings,
      icons: iconIds,
      shots: shotIds,
      data: {
        name: words(writing?.name ?? about.name.replace(/[-_]+/g, ' '), LIMITS.name),
        type: writing?.type ?? 'app',
        color: iconIds[0].color,
        tagline: writing ? { en: words(writing.tagline.en, LIMITS.tagline), cs: words(writing.tagline.cs, LIMITS.tagline) } : pair(words(about.description || (first.length <= LIMITS.tagline ? first : ''), LIMITS.tagline)),
        about: writing ? cleaned(writing.about, LIMITS.about) : pair(plainAbout),
        genres: (writing?.genres ?? []).slice(0, LIMITS.genres),
        features: (writing?.features ?? []).slice(0, LIMITS.features),
        repo: about.html_url,
        icon: iconIds[0].id,
        shots: shotIds.slice(0, LIMITS.shots),
        version: {
          version: version.version,
          prerelease: version.prerelease,
          files: version.files.slice(0, LIMITS.files),
          notes: writing ? cleaned(writing.notes, LIMITS.notes) : pair(clean(version.notes, LIMITS.notes)),
        },
      },
    };
  }

  async function add(id: string, sent: unknown) {
    const from = drafts.get(id);
    if (!from) throw new Told('Tenhle návrh už neplatí. Vlož odkaz znovu.');
    const { data, problems } = checkSubmission({ ...(sent as object), slug: undefined, message: '' });
    if (Object.keys(problems).length) throw new Told(explain(problems));
    const slug = slugOf(data.name);
    const folder = path.join(folders(repo).apps, slug);
    if (fs.existsSync(folder)) throw new Told(`Aplikace s názvem ${data.name} už v obchodě je. Dej jí jiný název.`);
    const lists = [folders(repo).people].map((file) => [file, fs.readFileSync(file)] as const);
    const avatars = new Set(fs.readdirSync(folders(repo).pictures));
    try {
      await writeSubmission(repo, { id, slug, update: false, created: Date.now(), user: from.owner, data }, async (p) => {
        const bytes = from.pictures.get(p);
        if (!bytes) throw new Told('Vybraný obrázek chybí. Vlož odkaz znovu.');
        return bytes;
      }, avatar, from.date);
      await sync(slug);
    } catch (error) {
      // The website didn't take it, so everything goes back to how it was.
      fs.rmSync(folder, { recursive: true, force: true });
      for (const [file, bytes] of lists) fs.writeFileSync(file, bytes);
      for (const file of fs.readdirSync(folders(repo).pictures)) if (!avatars.has(file)) fs.rmSync(path.join(folders(repo).pictures, file));
      throw error;
    }
    drafts.delete(id);
    return { slug };
  }

  /** Takes an app out of the store. Its author stays in developers.json, the website shows only people with an app. */
  function remove(slug: string) {
    if (!slugs().includes(slug)) throw new Told('Tahle aplikace v obchodě není.');
    if (slugs().length < 2) throw new Told('Poslední aplikaci odebrat nejde, obchod by byl prázdný.');
    fs.rmSync(path.join(folders(repo).apps, slug), { recursive: true, force: true });
    return { slug };
  }
  /** Brings a removed app back the way it was in the last commit. */
  async function restore(slug: string) {
    if (slug !== slugOf(slug) || fs.existsSync(path.join(folders(repo).apps, slug, 'index.md'))) throw new Told('Tuhle aplikaci není proč vracet.');
    await git('checkout', '-q', 'HEAD', '--', `${PATHS[0]}/${slug}`);
    return { slug };
  }

  /** What the commit is going to say. */
  async function message(closes: { slug: string; line: string }[]) {
    const status = (await git('status', '--porcelain', '-uall', '--', PATHS[0])).split('\n').filter(Boolean);
    const touched = [...new Set(status.map((l) => /src\/content\/apps\/([\w-]+)\//.exec(l)?.[1]).filter((s) => s !== undefined))];
    const lines = await Promise.all(
      touched.map(async (slug) => {
        const own = closes.find((c) => c.slug === slug);
        if (own) return own.line;
        const now = current(repo, slug);
        if (!now) return `Remove ${slug}`;
        if (status.filter((l) => l.includes(`/${slug}/`)).every((l) => l.endsWith('/reviews.yml'))) return `Update reviews of ${now.name}`;
        const old = await git('show', `HEAD:${PATHS[0]}/${slug}/versions.yml`).catch(() => undefined);
        if (old === undefined) return `Add ${now.name}`;
        const newest = versionsOf(slug)[0].version;
        return (parse(old).versions as NewVersion[])[0].version === newest ? `Update ${now.name}` : `Update ${now.name} to ${newest}`;
      }),
    );
    if (lines.length < 2) return lines[0] ?? 'Update the store';
    return `Update the store\n\n${lines.map((l) => `- ${l}`).join('\n')}`;
  }

  async function ahead() {
    try {
      return Number(await git('rev-list', '--count', 'origin/main..HEAD'));
    } catch {
      return 0;
    }
  }

  async function publish(closes: { slug: string; line: string }[]) {
    const branch = (await git('rev-parse', '--abbrev-ref', 'HEAD')).trim();
    if (branch !== 'main') throw new Told(`V repozitáři je otevřená větev ${branch}. Web se dělá z větve main, přepni na ni.`);
    await git('fetch', '-q', 'origin', 'main');
    if (Number(await git('rev-list', '--count', 'HEAD..origin/main'))) {
      await git('merge', '-q', '--ff-only', 'origin/main').catch(() => {
        throw new Told('Na GitHubu jsou novější změny, které v počítači nemáš, a nejdou spojit samy. Stáhni je (pull) a zkus to znovu.');
      });
    }
    await build();
    if ((await git('status', '--porcelain', '-uall', '--', ...PATHS)).trim()) {
      const text = await message(closes);
      await git('add', '-A', '--', ...PATHS);
      // Only these paths, so other unfinished work stays out even when it's staged.
      await git('commit', '-q', '-m', text, '--', ...PATHS);
    } else if (!(await ahead())) throw new Told('Není co odeslat.');
    await git('push', '-q', 'origin', 'HEAD:main').catch((error) => {
      throw new Told(`Commit je hotový, ale push neprošel. Zkus to znovu.\n${error.message}`);
    });
    return { commit: (await git('rev-parse', '--short', 'HEAD')).trim() };
  }

  return {
    look: async () => {
      const apps = await Promise.all(slugs().map(look));
      const order = ['new', 'failed', 'current', 'manual'];
      return apps.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name, 'cs'));
    },
    update,
    draft,
    add,
    remove,
    restore,
    ahead,
    publish,
    picture: (id: string) => [...drafts.values()].map((d) => d.pictures.get(id)).find(Boolean),
  };
}

/* Pictures. Sharp comes from the website, which already needs it. */
type Sharp = typeof import('sharp');
const sharpOf = (repo: string): Sharp => {
  const at = fs.existsSync(path.join(repo, 'node_modules/sharp')) ? repo : path.join(import.meta.dirname, '..');
  return createRequire(path.join(at, 'package.json'))('sharp');
};

async function shrinkIcon(repo: string, bytes: Uint8Array) {
  const sharp = sharpOf(repo);
  const { width = 0, height = 0, format } = await sharp(bytes).metadata();
  if (format !== 'svg' && Math.min(width, height) < 48) return undefined;
  const size = format === 'svg' ? 512 : Math.min(512, Math.max(width, height));
  const image = sharp(bytes, format === 'svg' ? { density: 300 } : {}).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
  const png = await image.png().toBuffer();
  const small = png.length < LIMITS.iconBytes ? png : await image.webp({ quality: 90 }).toBuffer();
  const { data } = await sharp(png).resize(32, 32).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(small), color: mainColor(data) };
}
/** The colour that stands out the most, counted by hue. */
function mainColor(data: Uint8Array) {
  const bins = Array.from({ length: 18 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = data.subarray(i, i + 4);
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    if (a < 200 || max < 90 || range / max < 0.25) continue;
    const turn = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
    const weight = (range / 255) * (max / 255);
    [1, r, g, b].forEach((v, k) => (bins[Math.round(turn * 3 + 18) % 18][k] += v * weight));
  }
  const [n, ...rgb] = bins.sort((a, b) => b[0] - a[0])[0];
  return n ? `#${rgb.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}` : '#7c86ff';
}
async function shrinkShot(repo: string, bytes: Uint8Array) {
  const image = sharpOf(repo)(bytes);
  const { width = 0, height = 0 } = await image.metadata();
  // Smaller ones are badges and icons.
  if (width < 250 || height < 200) return undefined;
  const made = await image.rotate().resize(1920, 1920, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  return made.length < LIMITS.shotBytes ? new Uint8Array(made) : undefined;
}
