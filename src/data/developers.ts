// Everyone whose work is in the store. The key goes into "developers" in the app's index.md.
// The review app adds people by itself: a line in developers.json and a picture in src/assets/developers.
// "id" is the number of their GitHub account. It stays the same when they rename the account.
import type { ImageMetadata } from 'astro';
import people from './developers.json';

const pictures = import.meta.glob<{ default: ImageMetadata }>('../assets/developers/*.{png,jpg,jpeg,webp}', { eager: true });

export interface Developer {
  key: string;
  name: string;
  id: number;
  url: string;
  picture: ImageMetadata;
}

export const DEVELOPERS: Record<string, Developer> = Object.fromEntries(
  Object.entries(people).map(([key, { name, github, id }]) => {
    const picture = Object.entries(pictures).find(([path]) => path.split('/').pop()!.replace(/\.\w+$/, '') === key)?.[1].default;
    if (!picture) throw new Error(`src/assets/developers is missing a picture for "${key}"`);
    return [key, { key, name, id, url: `https://github.com/${github}`, picture }];
  }),
);
