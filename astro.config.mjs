// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://store.opikula.dev',
  trailingSlash: 'always',
  // The address the app's README gives. A folder of an app can't have a plus in its name.
  redirects: { '/app/obsidian+': '/app/obsidian-plus/' },
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/404'),
      i18n: { defaultLocale: 'en', locales: { en: 'en', cs: 'cs' } },
    }),
  ],
});
