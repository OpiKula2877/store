export const SITE = {
  name: 'OpiKula Store',
  url: 'https://store.opikula.dev',
  author: 'OpiKula',
  github: 'https://github.com/OpiKula2877',
};

export type Lang = 'en' | 'cs';

export function localePath(lang: Lang, path = '/') {
  return lang === 'en' ? path : `/cs${path}`;
}
