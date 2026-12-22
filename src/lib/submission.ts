// What people send in the form, and the rules it has to follow. The form packs it into a ZIP that travels
// in a GitHub issue. The review app checks it again with the same function, because a ZIP can be changed by hand.
import { COLLECTIONS, FEATURES, GENRES, PLATFORM_LABELS, TYPES, type AppType, type Collection, type Feature, type Genre, type Platform } from '../data/taxonomy.ts';

export type Both = { en: string; cs: string };
export interface NewVersion {
  version: string;
  prerelease: boolean;
  files: { platform: Platform; url: string; sizeMB?: number }[];
  notes: Both;
}
export interface Submission {
  /** Folder of the app being updated. A new app doesn't have one yet. */
  slug?: string;
  name: string;
  type: AppType;
  color: string;
  tagline: Both;
  about: Both;
  genres: Genre[];
  features: Feature[];
  collections: Collection[];
  repo?: string;
  /** "keep:icon.png" for a picture that is already in the store, otherwise the name of a file in the ZIP. */
  icon: string;
  shots: string[];
  /** Always there for a new app. An update can change only the texts and pictures. */
  version?: NewVersion;
  /** A note for the store owner. */
  message: string;
}

export const LIMITS = {
  name: 40,
  tagline: 90,
  about: 5000,
  notes: 3000,
  message: 1000,
  version: 30,
  url: 600,
  genres: 5,
  features: 15,
  collections: 3,
  // With all of them the ZIP still fits into the 25 MB GitHub allows.
  shots: 12,
  files: 12,
  iconBytes: 1_000_000,
  shotBytes: 2_000_000,
};

/** The ZIP: this file with the texts, and the pictures named by their ids. */
export const DATA_FILE = 'submission.json';
export const zipName = (slug: string) => `store-${slug}.zip`;
/** Stands in the text of the issue, so the review app knows it even when the ZIP is missing. */
export const MARK = '<!-- store-submission -->';

export type Problem =
  | 'missing'
  | 'tooLong'
  | 'tooMany'
  | 'badName'
  | 'badChoice'
  | 'badColor'
  | 'badUrl'
  | 'badVersion'
  | 'badSize'
  | 'badPicture'
  | 'html'
  | 'badLink'
  | 'noVersion';
export type Problems = Record<string, Problem>;

const UPLOAD = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const KEEP = /^keep:[a-z0-9-]+\.(png|jpe?g|webp)$/;
// Invisible characters and the ones that turn the direction of writing around.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export function slugOf(name: string) {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

export function goodUrl(value: string) {
  if (value.length > LIMITS.url || /[\s"'<>\\`]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.');
  } catch {
    return false;
  }
}

/** Texts are Markdown. HTML, pictures from elsewhere and links to anything but a web page are not allowed. */
export function textProblem(text: string): Problem | undefined {
  if (/<[a-z!/?]/i.test(text) || /&(#|[a-z]+;)/i.test(text)) return 'html';
  if (/!\[/.test(text)) return 'badLink';
  for (const [, target] of text.matchAll(/\]\(\s*([^)\s]*)/g)) if (!goodUrl(target)) return 'badLink';
  for (const [, target] of text.matchAll(/\]:\s*(\S*)/g)) if (!goodUrl(target)) return 'badLink';
  return undefined;
}

type Raw = Record<string, unknown>;
const object = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function checkSubmission(input: unknown): { data: Submission; problems: Problems } {
  const raw = object(input);
  const problems: Problems = {};
  const line = (v: unknown) => (typeof v === 'string' ? v.replace(HIDDEN, '').replace(/\s+/g, ' ').trim() : '');
  const text = (v: unknown) => (typeof v === 'string' ? v.replaceAll('\r\n', '\n').replace(HIDDEN, '').trim() : '');

  const both = (field: string, v: unknown, read: (v: unknown) => string, max: number, needed: boolean): Both => {
    const pair = { en: read(object(v).en), cs: read(object(v).cs) };
    if (needed && !pair.en && !pair.cs) problems[field] = 'missing';
    for (const lang of ['en', 'cs'] as const) {
      if (pair[lang].length > max) problems[`${field}.${lang}`] = 'tooLong';
      const problem = read === text ? textProblem(pair[lang]) : undefined;
      if (problem) problems[`${field}.${lang}`] = problem;
    }
    return pair;
  };
  const choices = <K extends string>(field: string, v: unknown, known: Record<K, unknown>, max: number, needed = false): K[] => {
    const picked = [...new Set(list(v))];
    if (needed && !picked.length) problems[field] = 'missing';
    if (picked.length > max) problems[field] = 'tooMany';
    if (picked.some((k) => typeof k !== 'string' || !Object.hasOwn(known, k))) problems[field] = 'badChoice';
    return picked as K[];
  };

  const slug = raw.slug === undefined ? undefined : String(raw.slug);
  if (slug !== undefined && (!slug || slug !== slugOf(slug))) problems.slug = 'badChoice';

  const name = line(raw.name);
  if (!name) problems.name = 'missing';
  else if (name.length > LIMITS.name) problems.name = 'tooLong';
  else if (!slugOf(name)) problems.name = 'badName';

  const type = String(raw.type ?? '');
  if (!type) problems.type = 'missing';
  else if (!Object.hasOwn(TYPES, type)) problems.type = 'badChoice';
  const color = String(raw.color ?? '').toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(color)) problems.color = 'badColor';

  const repo = line(raw.repo);
  if (repo && !goodUrl(repo)) problems.repo = 'badUrl';

  const picture = (v: unknown) => typeof v === 'string' && (UPLOAD.test(v) || (slug !== undefined && KEEP.test(v)));
  const icon = String(raw.icon ?? '');
  if (!icon) problems.icon = 'missing';
  else if (!picture(icon)) problems.icon = 'badPicture';
  const shots = list(raw.shots) as string[];
  if (shots.length > LIMITS.shots) problems.shots = 'tooMany';
  else if (!shots.every(picture) || new Set(shots).size !== shots.length) problems.shots = 'badPicture';

  const own = Object.fromEntries(Object.entries(COLLECTIONS).filter(([, c]) => !('own' in c)));
  const data: Submission = {
    slug,
    name,
    type: type as AppType,
    color,
    tagline: both('tagline', raw.tagline, line, LIMITS.tagline, true),
    about: both('about', raw.about, text, LIMITS.about, true),
    genres: choices('genres', raw.genres, GENRES, LIMITS.genres, true),
    features: choices('features', raw.features, FEATURES, LIMITS.features),
    collections: choices('collections', raw.collections, own as typeof COLLECTIONS, LIMITS.collections),
    repo: repo || undefined,
    icon,
    shots,
    message: text(raw.message),
  };
  if (data.message.length > LIMITS.message) problems.message = 'tooLong';

  if (raw.version) {
    const v = object(raw.version);
    const version = line(v.version);
    if (!version) problems['version.version'] = 'missing';
    else if (version.length > LIMITS.version || !/^[0-9a-z][0-9a-z.+_-]*$/i.test(version)) problems['version.version'] = 'badVersion';
    const files = list(v.files).map(object);
    if (!files.length) problems['version.files'] = 'missing';
    if (files.length > LIMITS.files) problems['version.files'] = 'tooMany';
    data.version = {
      version,
      prerelease: v.prerelease === true,
      files: files.slice(0, LIMITS.files).map((f, i) => {
        const at = `version.files.${i}`;
        const platform = String(f.platform ?? '');
        if (!Object.hasOwn(PLATFORM_LABELS, platform)) problems[`${at}.platform`] = platform ? 'badChoice' : 'missing';
        const url = line(f.url);
        if (!goodUrl(url)) problems[`${at}.url`] = url ? 'badUrl' : 'missing';
        const size = f.sizeMB === undefined || f.sizeMB === null || f.sizeMB === '' ? undefined : Number(f.sizeMB);
        if (size !== undefined && !(size > 0 && size < 1_000_000)) problems[`${at}.sizeMB`] = 'badSize';
        return { platform: platform as Platform, url, ...(size === undefined ? {} : { sizeMB: Math.round(size * 10) / 10 || 0.1 }) };
      }),
      notes: both('version.notes', v.notes, text, LIMITS.notes, false),
    };
  } else if (slug === undefined) problems.version = 'noVersion';

  return { data, problems };
}

/** What kind of picture the bytes really are, whatever the file is called. */
export function pictureKind(bytes: Uint8Array): 'png' | 'jpg' | 'webp' | undefined {
  const starts = (at: number, ...what: number[]) => what.every((b, i) => bytes[at + i] === b);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (starts(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  return undefined;
}
