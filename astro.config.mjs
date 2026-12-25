// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://store.opikula.dev',
  trailingSlash: 'always',
  // Obsidian- used to be Obsidian+, and its README gives the address with a plus.
  redirects: {
    '/app/obsidian+': '/app/obsidian-minus/',
    '/app/obsidian-plus': '/app/obsidian-minus/',
    '/cs/app/obsidian-plus': '/cs/app/obsidian-minus/',
  },
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/404'),
      i18n: { defaultLocale: 'en', locales: { en: 'en', cs: 'cs' } },
    }),
  ],
});
