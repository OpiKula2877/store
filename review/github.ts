// Reads repositories on GitHub: what they are, their releases and pictures. Nothing is ever written there.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { LIMITS } from '../src/lib/submission.ts';
import type { Platform } from '../src/data/taxonomy.ts';
import { Told } from './inbox.ts';

/** Answers a question to api.github.com. Undefined means it isn't there. */
export type Api = (route: string) => Promise<unknown>;
export interface Release {
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string;
  assets: { name: string; size: number; browser_download_url: string }[];
}
export interface Found {
  version: string;
  date: string;
  prerelease: boolean;
  files: { platform?: Platform; name: string; url: string; sizeMB?: number }[];
  notes: string;
}

/** The signed-in gh allows thousands of questions an hour. Without it GitHub allows 60. */
export function openApi(get: typeof fetch = fetch): Api {
  let gh = true;
  return async (route) => {
    if (gh) {
      const said = await new Promise<{ out?: string; error?: string; missing?: boolean }>((done) =>
        execFile('gh', ['api', route], { maxBuffer: 60_000_000, timeout: 40_000, windowsHide: true }, (error, out, err) => done(error ? { error: err, missing: !/HTTP \d/.test(err) } : { out })),
      );
      if (said.out !== undefined) return JSON.parse(said.out);
      if (/HTTP 404/.test(said.error ?? '')) return undefined;
      if (said.missing) gh = false;
    }
    const response = await get(`https://api.github.com/${route}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'opikula-store-review' }, signal: AbortSignal.timeout(20_000) }).catch(() => {
      throw new Told('GitHub neodpovídá. Zkontroluj internet a zkus to znovu.');
    });
    if (response.status === 404) return undefined;
    if (response.status === 403 || response.status === 429) throw new Told('GitHub teď další dotazy nepovolí. Zkus to za hodinu, nebo se přihlas příkazem gh auth login.');
    if (!response.ok) throw new Told(`GitHub odpověděl chybou ${response.status}.`);
    return response.json();
  };
}

/** "owner/name" from anything that looks like a link to a repository. */
export function repoOf(link: string | undefined) {
  const found = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec((link ?? '').trim());
  return found && !/^\.+$/.test(found[2]) ? `${found[1]}/${found[2]}` : undefined;
}

const KINDS: [RegExp, Platform][] = [
  [/\.apk$/, 'android'],
  [/\.(exe|msi|msix|msixbundle|appx)$/, 'windows'],
  [/\.(dmg|pkg)$/, 'macos'],
  [/\.(deb|rpm|appimage|flatpak|snap)$/, 'linux'],
  [/\.ipa$/, 'ios'],
  [/\.vsix$/, 'vscode'],
  [/\.xpi$/, 'firefox'],
  [/\.crx$/, 'chrome'],
  [/\.user\.js$/, 'userscript'],
  [/\.whl$/, 'python'],
  [/\.jar$/, 'java'],
];
const ARCHIVE = /\.(zip|7z|rar|tar|tgz|tar\.(gz|xz|bz2|zst))$/;
export const kindOf = (name: string) => /\.(tar\.\w+|user\.js|\w+)$/.exec(name.toLowerCase())?.[1] ?? '';

/** The system a file is for. Undefined when the name doesn't say, null when it isn't meant for people. */
export function systemOf(name: string): Platform | undefined | null {
  const low = name.toLowerCase();
  const sure = KINDS.find(([pattern]) => pattern.test(low));
  if (sure) return sure[1];
  if (!ARCHIVE.test(low) || /(^|[-_.])(source|src|symbols|debug|dbg|pdb)([-_.]|$)/.test(low)) return null;
  // "darwin" has "win" in it, so it goes first
  if (/mac|darwin|osx/.test(low)) return 'macos';
  if (/win/.test(low)) return 'windows';
  if (/linux/.test(low)) return 'linux';
  if (/android/.test(low)) return 'android';
  return undefined;
}

export const versionOf = (tag: string) => (/\d[0-9a-z.+_-]*$/i.exec(tag)?.[0] ?? tag).replace(/[^0-9a-z.+_-]/gi, '-').slice(0, LIMITS.version);
const same = (v: string) => versionOf(v).toLowerCase().replace(/(\.0)+$/, '');

export function readRelease(release: Release): Found {
  return {
    version: versionOf(release.tag_name),
    date: release.published_at.slice(0, 10),
    prerelease: release.prerelease,
    files: release.assets.flatMap((a) => {
      const platform = systemOf(a.name);
      return platform === null ? [] : [{ platform, name: a.name, url: a.browser_download_url, sizeMB: Math.round((a.size / 1048576) * 10) / 10 || 0.1 }];
    }),
    notes: release.body ?? '',
  };
}

type Known = { version: string; date: unknown; files: { platform: Platform; url: string }[] }[];
/** Releases that aren't in the store yet, the newest first. Files whose system isn't clear follow the older versions. */
export function newer(releases: Release[], known: Known): Found[] {
  const have = new Set(known.map((v) => same(v.version)));
  const last = Math.max(0, ...known.map((v) => new Date(v.date as string).valueOf() || 0));
  const before = new Map(known.toReversed().flatMap((v) => v.files.map((f) => [kindOf(f.url), f.platform] as const)));
  const found: Found[] = [];
  for (const release of releases.filter((r) => !r.draft && r.published_at).sort((a, b) => b.published_at.localeCompare(a.published_at))) {
    if (have.has(same(release.tag_name))) break;
    const one = readRelease(release);
    if (new Date(one.date).valueOf() < last) break;
    one.files = one.files.flatMap((f) => (f.platform || before.has(kindOf(f.name)) ? [{ ...f, platform: f.platform ?? before.get(kindOf(f.name)) }] : [])).slice(0, LIMITS.files);
    if (one.files.length) found.push(one);
  }
  return found;
}

/** Makes a text from GitHub follow the store's rules: no HTML, no pictures and only full links. */
export function clean(text: string, max: number) {
  let out = text
    .replaceAll('\r\n', '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/`[^`\n]*`/g, (code) => code.replaceAll('<', '‹').replaceAll('>', '›'))
    // A picture that is a link, mostly a badge
    .replace(/\[!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])\](\([^)]*\)|\[[^\]]*\])/g, '')
    .replace(/!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])/g, '')
    .replace(/<(https?:\/\/[^\s>]+)>/g, '$1')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/<(?=[a-z!/?])/gi, '‹')
    .replace(/&lt;/g, '‹')
    .replace(/&gt;/g, '›')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(?=#|[a-z]+;)/gi, '＆')
    .replace(/\[([^\]]*)\]\((?!https:\/\/[^\s()"'<>\\`]+\))[^)]*\)/g, '$1')
    .replace(/^\s*\[[^\]]+\]:.*$/gm, '')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/\]:/g, '] :')
    .replace(/!\[/g, '[')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (out.length > max) {
    const cut = out.slice(0, max - 2);
    out = `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), max / 2)).trimEnd()}\n…`;
  }
  return out;
}

const HOSTS = ['raw.githubusercontent.com', 'user-images.githubusercontent.com', 'private-user-images.githubusercontent.com', 'github.com', 'avatars.githubusercontent.com'];
/** Downloads a picture, only from GitHub. */
export async function pictureFrom(url: string, get: typeof fetch) {
  if (!HOSTS.includes(new URL(url).hostname)) throw new Error('Obrázek není na GitHubu.');
  const response = await get(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.body) throw new Error(`Obrázek nejde stáhnout (${response.status}).`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += part.length) > 25_000_000) throw new Error('Obrázek je moc velký.');
    parts.push(part);
  }
  return new Uint8Array(Buffer.concat(parts));
}

const PICTURE = /\.(png|jpe?g|webp|gif)$/i;
/** Pictures from the README in their order, then from folders with screenshots. */
export function shotUrls(readme: string, readmePath: string, tree: { path: string }[], raw: string) {
  const inText = [...readme.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)/gi)].map((m) => m[1] ?? m[2]);
  const urls = inText.flatMap((link) => {
    if (/^https?:/i.test(link)) {
      const url = link.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/([^?]+).*$/i, 'https://raw.githubusercontent.com/$1/$2');
      return URL.canParse(url) && HOSTS.includes(new URL(url).hostname) && !/\.svg|\/badge|\/workflows\//i.test(url) ? [url] : [];
    }
    let file: string;
    try {
      file = decodeURIComponent(link.split(/[?#]/)[0]);
    } catch {
      return [];
    }
    file = file.startsWith('/') ? file.slice(1) : path.posix.join(path.posix.dirname(readmePath), file);
    return PICTURE.test(file) && !file.startsWith('..') ? [raw + encode(file)] : [];
  });
  const folders = tree.filter((f) => PICTURE.test(f.path) && /(^|\/)(screen-?shots?|previews?)[^/]*\//i.test(f.path)).map((f) => raw + encode(f.path));
  const isIcon = (url: string) => /(^|[/_-])(icon|logo|favicon|ic_launcher)[^/]*$/i.test(url);
  return [...new Set([...urls, ...folders])].filter((u) => !isIcon(u)).slice(0, LIMITS.shots + 6);
}
const encode = (file: string) => file.split('/').map(encodeURIComponent).join('/');

/** Files that look like the app's icon, the best first. */
export function iconUrls(tree: { path: string; size?: number }[], raw: string) {
  const score = (file: string, size = 0) => {
    const low = file.toLowerCase();
    const name = low.split('/').pop()!;
    if (!/\.(png|webp|jpe?g|svg)$/.test(name) || /node_modules|(^|\/)(test|vendor)/.test(low) || size > 5_000_000) return 0;
    let points = /^(app[-_]?)?icon\b/.test(name) ? 60 : /^ic_launcher\.|^ic_launcher-/.test(name) ? 50 : /^(app[-_]?)?logo\b/.test(name) ? 55 : /logo/.test(name) ? 40 : /icon/.test(name) ? 30 : /favicon/.test(name) ? 20 : 0;
    if (!points) return 0;
    if (/foreground|background|monochrome|round|badge|tray|small|dark|light|notification/.test(name)) points -= 25;
    // Templates put their own icon into these folders.
    if (/(^|\/)(example|web|windows|macos|ios|linux|runner)\//.test(low)) points -= 15;
    if (/(^|\/)(assets|images?|img|resources|docs|\.github)\//.test(low)) points += 10;
    if (/(1024|512|256|xxxhdpi)/.test(low)) points += 8;
    if (/(16|24|32|48)(x|\.|@)/.test(name)) points -= 15;
    return points - file.split('/').length + Math.min(5, size / 20_000);
  };
  return tree
    .map((f) => ({ url: raw + encode(f.path), points: score(f.path, f.size) }))
    .filter((f) => f.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 4)
    .map((f) => f.url);
}
