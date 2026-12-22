// Everyone whose work is in the store. The key goes into "developers" in the app's index.md.
// To add someone, put their picture into src/assets/developers and add a line here.
import type { ImageMetadata } from 'astro';
import opikula from '../assets/developers/opikula.png';
import spagy69 from '../assets/developers/spagy69.png';
import kralicekgamer from '../assets/developers/kralicekgamer.png';
import piotrulos from '../assets/developers/piotrulos.png';

export const OWNER = 'opikula';

export const DEVELOPERS = {
  opikula: { name: 'OpiKula', url: 'https://github.com/OpiKula2877', picture: opikula },
  spagy69: { name: 'Spagy69', url: 'https://github.com/Spagy69', picture: spagy69 },
  kralicekgamer: { name: 'kralicekgamer', url: 'https://github.com/kralicekgamer', picture: kralicekgamer },
  piotrulos: { name: 'piotrulos', url: 'https://github.com/piotrulos', picture: piotrulos },
} satisfies Record<string, { name: string; url: string; picture: ImageMetadata }>;

export type Developer = keyof typeof DEVELOPERS;
