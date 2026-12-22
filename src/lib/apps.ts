import type { ImageMetadata } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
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
  /** Newest stable version, or the newest pre-release if there is no stable one. */
  latest: Version;
  icon: ImageMetadata;
  shots: ImageMetadata[];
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

const inFolder = <T>(files: Record<string, T>, slug: string) =>
  Object.entries(files)
    .filter(([path]) => path.includes(`/apps/${slug}/`))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .map(([, file]) => file);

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
    return {
      ...data,
      slug,
      ink: inkOn(data.color),
      platforms,
      versions,
      latest: versions.find((v) => !v.prerelease) ?? versions[0],
      icon,
      shots: images,
      video: inFolder(videos, slug)[0],
      portrait: images.length ? images[0].height > images[0].width : platforms.every((p) => p === 'android' || p === 'ios'),
    };
  });

  const stage = apps.flatMap((a) => (a.stage ? [a.stage] : []));
  const twice = stage.find((n, i) => stage.indexOf(n) !== i);
  if (twice) throw new Error(`Two apps have "stage: ${twice}". Each place on the stage (1 to 6) can hold one app.`);

  return apps.sort((a, b) => b.versions[0].date.valueOf() - a.versions[0].date.valueOf() || a.name.localeCompare(b.name));
}

let cache: Promise<StoreApp[]> | undefined;
/** All apps, most recently updated first. */
export const getApps = () => (import.meta.env.DEV ? load() : (cache ??= load()));

/** Every app, the ones with a place on the stage first. */
export const stageApps = (apps: StoreApp[]) => apps.toSorted((a, b) => (a.stage ?? 99) - (b.stage ?? 99));

/** Some versions are not a file but a page: a website, a package on npm or a mod on Nexus Mods. */
export const isPage = (url: string) => !/\.(exe|msi|zip|apk|dmg|appimage|deb)$/i.test(url);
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
