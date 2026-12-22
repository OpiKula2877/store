# OpiKula Store

Osobní obchod s mými aplikacemi a hrami a s pracemi kamarádů: **https://store.opikula.dev**

Web je statický. Každá aplikace má vlastní složku a web se přestaví po každém pushi do `main`. Data z GitHub API se nečtou, takže novou verzi je potřeba přidat ručně.

## Přidání aplikace

```bash
npm run new-app "Moje hra"
```

Příkaz založí složku `src/content/apps/moje-hra/`. Název složky je zároveň adresa: `/app/moje-hra/`.

| soubor | co v něm je |
| --- | --- |
| `icon.png` | ikona, čtverec, ideálně 512 × 512 |
| `1.png`, `2.png`, … | screenshoty v pořadí, ve kterém se mají ukazovat (nepovinné) |
| `preview.mp4` | krátké video, na kartě se přehraje po najetí myší (nepovinné) |
| `index.md` | údaje o aplikaci a anglický popis |
| `index.cs.md` | český popis (když chybí, ukáže se anglický) |
| `versions.yml` | verze a odkazy ke stažení |

Obrázky můžou být i `.jpg` nebo `.webp` a zmenší se samy. Když má aplikace méně než tři screenshoty, doplní se plakáty z ikony, hesel a údajů o verzi.

### Údaje v `index.md`

| pole | význam |
| --- | --- |
| `name` | název |
| `type` | `app`, `game`, `tool` (nástroj) nebo `mod` |
| `developers` | kdo to udělal, klíče z [`src/data/developers.ts`](src/data/developers.ts); když pole chybí, je to `opikula` |
| `color` | barva, která kolem aplikace svítí, například `'#19d3ae'` |
| `tagline` | jedna věta, anglicky a česky |
| `highlights` | přesně tři krátká hesla na plakát, anglicky a česky |
| `genres`, `features`, `collections` | seznamy, možné hodnoty jsou v [`src/data/taxonomy.ts`](src/data/taxonomy.ts) |
| `fromSource` | systémy, pro které se aplikace sestavuje ze zdrojového kódu |
| `stage` | pořadí na začátku jeviště, 1 až 6, každé číslo jen jednou; ostatní aplikace jdou za nimi od naposledy aktualizované |
| `repo` | odkaz na repozitář |

## Nový vývojář

Profilovku ulož do `src/assets/developers/` a přidej řádek do [`src/data/developers.ts`](src/data/developers.ts). U aplikací, které nejsou moje, se jméno s fotkou ukáže samo a vede na GitHub.

## Nová verze

Do `versions.yml` přidej nahoru další položku:

```yaml
versions:
  - version: '1.2.0'
    date: 2026-12-24
    files:
      - { platform: windows, url: https://github.com/…/Setup.exe, sizeMB: 83.5 }
      - { platform: android, url: https://github.com/…/app.apk, sizeMB: 12 }
    notes:
      en: |
        - What changed
      cs: |
        - Co je nového
```

- `platform` je `windows`, `android`, `linux`, `macos`, `ios`, `web` nebo `node`.
- `url` může vést i na stránku (web, npm, Nexus Mods). Tlačítko pak místo stažení nabídne její otevření.
- Číslo verze piš do uvozovek. U bety přidej `prerelease: true`.
- Soubory nahraj do GitHub Releases a vlož přímý odkaz. Do webu se nevejdou, GitHub povolí nejvýš 100 MB na soubor.
- Tag na GitHubu má být ve tvaru `v1.2.0`, používá se pro odkazy na zdrojový kód.

Překlep nebo chybějící údaj zastaví build a vypíše, ve které aplikaci je.

## Vývoj

```bash
npm install
npm run dev      # http://localhost:4321
npm run check    # kontrola typů
npm run build    # výstup v dist/
```
