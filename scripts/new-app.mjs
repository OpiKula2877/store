// npm run new-app "Moje hra"  creates src/content/apps/moje-hra with templates to fill in.
import fs from 'node:fs';
import path from 'node:path';

const name = process.argv.slice(2).join(' ').trim();
if (!name) {
  console.error('Napiš název: npm run new-app "Moje hra"');
  process.exit(1);
}
const slug = name
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');
const dir = path.join(import.meta.dirname, '../src/content/apps', slug);
if (!slug || fs.existsSync(dir)) {
  console.error(slug ? `Složka src/content/apps/${slug} už existuje.` : 'Název musí obsahovat písmena nebo číslice.');
  process.exit(1);
}
const quoted = (s) => `'${s.replaceAll("'", "''")}'`;

fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(
  path.join(dir, 'index.md'),
  `---
name: ${quoted(name)}
type: app # app, game, tool nebo mod
# developers: [spagy69] # když to není moje, viz src/data/developers.ts
color: '#6a8dff' # barva, která kolem appky svítí
tagline:
  en: 'What it does in one sentence'
  cs: 'Co umí, jednou větou'
highlights: # tři krátká hesla na plakát, když chybí screenshoty
  en: ['First', 'Second', 'Third']
  cs: ['První', 'Druhé', 'Třetí']
# Možné hodnoty jsou v src/data/taxonomy.ts
genres: [tools]
features: []
collections: []
# stage: 1 # pořadí na začátku jeviště, 1 až 6
repo: https://github.com/OpiKula2877/${name.replace(/\s+/g, '-')}
---

English description.
`,
);
fs.writeFileSync(path.join(dir, 'index.cs.md'), 'Český popis.\n');
fs.writeFileSync(
  path.join(dir, 'versions.yml'),
  `# Nejnovější verze patří nahoru.
versions:
  - version: '1.0.0'
    date: ${new Date().toISOString().slice(0, 10)}
    files:
      - { platform: windows, url: https://github.com/OpiKula2877/REPO/releases/download/v1.0.0/SOUBOR.exe, sizeMB: 10 }
    notes:
      en: First version.
      cs: První verze.
`,
);
console.log(`Hotovo: src/content/apps/${slug}
Teď do té složky dej icon.png a screenshoty 1.png, 2.png… a uprav index.md, index.cs.md a versions.yml.`);
