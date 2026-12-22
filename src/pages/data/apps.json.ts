// Which apps are in the store. The form offers them for updating and knows which names and versions are taken.
import type { APIRoute } from 'astro';
import { getApps } from '../../lib/apps';

export const GET: APIRoute = async () =>
  Response.json({
    apps: (await getApps()).map((a) => ({
      slug: a.slug,
      name: a.name,
      versions: a.versions.map((v) => v.version),
    })),
  });
