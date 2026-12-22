// Everything the form needs to fill itself in when an author updates their app.
import type { APIRoute } from 'astro';
import { getImage } from 'astro:assets';
import { getEntry } from 'astro:content';
import { getApps } from '../../../lib/apps';

export const getStaticPaths = async () => (await getApps()).map((a) => ({ params: { slug: a.slug } }));

export const GET: APIRoute = async ({ params }) => {
  const app = (await getApps()).find((a) => a.slug === params.slug)!;
  const small = async (src: ImageMetadata, height: number) => (await getImage({ src, height, format: 'webp' })).src;
  return Response.json({
    slug: app.slug,
    name: app.name,
    type: app.type,
    color: app.color,
    tagline: app.tagline,
    about: {
      en: (await getEntry('apps', app.slug))?.body?.trim() ?? '',
      cs: (await getEntry('czech', app.slug))?.body?.trim() ?? '',
    },
    genres: app.genres,
    features: app.features,
    collections: app.collections,
    repo: app.repo ?? '',
    icon: { keep: `keep:${app.iconFile}`, url: await small(app.icon, 208) },
    shots: await Promise.all(app.shots.map(async (s, i) => ({ keep: `keep:${app.shotFiles[i]}`, url: await small(s, 480) }))),
    latest: { version: app.latest.version, files: app.latest.files },
    versions: app.versions.map((v) => v.version),
  });
};
