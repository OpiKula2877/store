import type { ImageMetadata } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import { DEVELOPERS } from '../data/developers';
import { PLATFORM_LABELS, keys, type Platform } from '../data/taxonomy';

type Data = CollectionEntry<'apps'>['data'];
export type Version = CollectionEntry<'versions'>['data']['versions'][number];
export type AppFile = Version['files'][number];

export interface StoreApp extends Data {
  slug: string;
  /** Black or white, whichever reads better on the app's colour. */
  ink: string;
  /** Systems with a file in any version, then systems it can be built for. */
  platforms: Platform[];
  versions: Version[];
  /** When it came to the store and when anything about it last changed there. */
  since: Date;
  changed: Date;
  /** Newest stable version, or the newest pre-release if there is no stable one. */
  latest: Version;
  icon: ImageMetadata;
  iconFile: string;
  shots: ImageMetadata[];
  shotFiles: string[];
  video?: string;
  /** Phone-shaped panels instead of wide ones. */
  portrait: boolean;
}

type Images = Record<string, { default: ImageMetadata }>;
const icons: Images = import.meta.glob('../content/apps/*/icon.{png,jpg,jpeg,webp}', { eager: true });
const shots: Images = import.meta.glob('../content/apps/*/[0-9]*.{png,jpg,jpeg,webp}', { eager: true });
const videos: Record<string, string> = import.meta.glob('../content/apps/*/preview.{mp4,webm}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const sorted = <T>(files: Record<string, T>, slug: string) =>
  Object.entries(files)
    .filter(([path]) => path.includes(`/apps/${slug}/`))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
const inFolder = <T>(files: Record<string, T>, slug: string) => sorted(files, slug).map(([, file]) => file);
const fileNames = (files: Images, slug: string) => sorted(files, slug).map(([path]) => path.split('/').pop()!);

function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#0b0b0c' : '#ffffff';
}

async function load(): Promise<StoreApp[]> {
  const [entries, versionFiles] = await Promise.all([getCollection('apps'), getCollection('versions')]);

  const apps = entries.map(({ id: slug, data }) => {
    const versions = versionFiles
      .find((v) => v.id === slug)
      ?.data.versions.toSorted((a, b) => b.date.valueOf() - a.date.valueOf() || b.version.localeCompare(a.version, 'en', { numeric: true }));
    if (!versions) throw new Error(`src/content/apps/${slug} is missing versions.yml`);
    const icon = inFolder(icons, slug)[0]?.default;
    if (!icon) throw new Error(`src/content/apps/${slug} is missing icon.png`);

    const has = new Set<Platform>([...versions.flatMap((v) => v.files.map((f) => f.platform)), ...data.fromSource]);
    const platforms = keys(PLATFORM_LABELS).filter((p) => has.has(p));
    const images = inFolder(shots, slug).map((m) => m.default);
    const since = data.added ?? versions.at(-1)!.date;
    return {
      ...data,
      since,
      changed: new Date(Math.max(since.valueOf(), versions[0].date.valueOf())),
      slug,
      ink: inkOn(data.color),
      platforms,
      versions,
      latest: versions.find((v) => !v.prerelease) ?? versions[0],
      icon,
      iconFile: fileNames(icons, slug)[0],
      shots: images,
      shotFiles: fileNames(shots, slug),
      video: inFolder(videos, slug)[0],
      portrait: images.length ? images[0].height > images[0].width : platforms.every((p) => p === 'android' || p === 'ios'),
    };
  });

  return apps.sort((a, b) => b.changed.valueOf() - a.changed.valueOf() || a.name.localeCompare(b.name));
}

let cache: Promise<StoreApp[]> | undefined;
/** All apps, whatever was added or updated last comes first. Everybody's apps follow the same order. */
export const getApps = () => (import.meta.env.DEV ? load() : (cache ??= load()));

/** Everybody with an app in the store, whoever added or updated something last comes first. */
export async function getPeople() {
  const apps = await getApps();
  return Object.values(DEVELOPERS)
    .map((dev) => ({ ...dev, apps: apps.filter((a) => (a.developers as string[]).includes(dev.key)) }))
    .filter((p) => p.apps.length > 0)
    .sort((a, b) => b.apps[0].changed.valueOf() - a.apps[0].changed.valueOf() || a.name.localeCompare(b.name));
}

/** Some versions are not a file but a page: a website, a package on npm or a mod on Nexus Mods. */
export const isPage = (url: string) => !/\.(exe|msi|msix|zip|7z|rar|apk|xapk|aab|ipa|dmg|pkg|appimage|deb|rpm|flatpak|flatpakref|snap|tar|gz|tgz|xz|zst|jar|vsix|xpi|crx|love|pck|iso|img|bin|hex|uf2|rom|nes|sfc|gb|gbc|gba|nds|3ds|cia|n64|z64|d64|adf|tap|p8|mcpack|mcaddon|mcworld|rbxl|rbxm|unitypackage|blend|stl|3mf|ttf|otf|pdf|epub|mp3|ogg|flac|wav)$/i.test(url);
export function pageLabel(url: string) {
  const { hostname } = new URL(url);
  if (hostname.endsWith('npmjs.com')) return 'app.openNpm';
  return hostname.endsWith('nexusmods.com') ? 'app.openNexus' : 'app.openWeb';
}

/** The newest file for each system: a stable version if there is one. */
export function newestFiles(app: StoreApp) {
  const order = [...app.versions.filter((v) => !v.prerelease), ...app.versions.filter((v) => v.prerelease)];
  const files: Partial<Record<Platform, { url: string; sizeMB?: number; version: string }>> = {};
  for (const p of app.platforms) {
    for (const v of order) {
      const file = v.files.find((f) => f.platform === p);
      if (file) {
        files[p] = { url: file.url, sizeMB: file.sizeMB, version: v.version };
        break;
      }
    }
  }
  return files;
}

export function related(app: StoreApp, apps: StoreApp[], count = 3) {
  const shared = (a: readonly string[], b: readonly string[]) => a.filter((x) => b.includes(x)).length;
  const score = (o: StoreApp) => shared(o.collections, app.collections) * 3 + shared(o.genres, app.genres) * 2 + shared(o.platforms, app.platforms) * 0.5;
  return apps
    .filter((o) => o.slug !== app.slug)
    .sort((a, b) => score(b) - score(a))
    .slice(0, count);
}
