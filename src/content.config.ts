import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { FEATURES, GENRES, PLATFORM_LABELS, TYPES, keys } from './data/taxonomy';
import people from './data/developers.json';

// Each app is a folder in src/content/apps. The folder name is its address: /app/<folder>/.
const base = './src/content/apps';
const folder = ({ entry }: { entry: string }) => entry.replace(/\\/g, '/').split('/')[0];
const both = z.object({ en: z.string(), cs: z.string() });
const platform = z.enum(keys(PLATFORM_LABELS));

const apps = defineCollection({
  loader: glob({ base, pattern: '*/index.md', generateId: folder }),
  schema: z.strictObject({
    name: z.string(),
    type: z.enum(keys(TYPES)),
    developers: z.array(z.enum(keys(people))).min(1),
    /** The day it came to the store, when that is later than its first version. */
    added: z.coerce.date().optional(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i, 'color must look like #19d3ae'),
    tagline: both,
    highlights: z.object({ en: z.array(z.string()).length(3), cs: z.array(z.string()).length(3) }),
    genres: z.array(z.enum(keys(GENRES))).min(1),
    features: z.array(z.enum(keys(FEATURES))).default([]),
    fromSource: z.array(platform).default([]),
    repo: z.url().optional(),
  }),
});

const czech = defineCollection({ loader: glob({ base, pattern: '*/index.cs.md', generateId: folder }) });

const versions = defineCollection({
  loader: glob({ base, pattern: '*/versions.yml', generateId: folder }),
  schema: z.strictObject({
    versions: z
      .array(
        z.strictObject({
          version: z.string("version must be in quotes, e.g. '1.0'"),
          date: z.coerce.date(),
          prerelease: z.boolean().default(false),
          files: z.array(z.strictObject({ platform, url: z.url(), sizeMB: z.number().optional() })).min(1),
          notes: z.union([z.string(), both]).optional(),
        }),
      )
      .min(1),
  }),
});

// Written by the review app, see src/lib/review.ts.
const reviews = defineCollection({
  loader: glob({ base, pattern: '*/reviews.yml', generateId: folder }),
  schema: z.strictObject({
    reviews: z.array(
      z.strictObject({
        id: z.string(),
        name: z.string(),
        date: z.iso.date(),
        stars: z.number().int().min(1).max(5).optional(),
        text: z.string().default(''),
        pros: z.array(z.string()).default([]),
        cons: z.array(z.string()).default([]),
        reply: z.strictObject({ text: z.string(), date: z.iso.date() }).optional(),
      }),
    ),
  }),
});

export const collections = { apps, czech, versions, reviews };
