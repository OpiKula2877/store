export const SITE = {
  name: 'OpiKula Store',
  url: 'https://store.opikula.dev',
  author: 'OpiKula',
  github: 'https://github.com/OpiKula2877',
  /** Submissions arrive here as issues. */
  repo: 'OpiKula2877/store',
  /** Reviews and comments arrive here as e-mails. */
  reviews: 'pelcsamuel464@gmail.com',
};

export type Lang = 'en' | 'cs';

export function localePath(lang: Lang, path = '/') {
  return lang === 'en' ? path : `/cs${path}`;
}
