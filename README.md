# OpiKula Store

Obchod s aplikacemi, hrami a mody zdarma, kam může přidat svoji věc kdokoli s účtem na GitHubu: **https://store.opikula.dev**

Web je statický. Každá aplikace má vlastní složku a web se přestaví po každém pushi do `main`.

## Jak se do obchodu dostane cizí aplikace

Není k tomu potřeba žádný server, žádosti chodí jako issues do tohohle repozitáře.

1. Autor na [store.opikula.dev/cs/submit](https://store.opikula.dev/cs/submit/) vyplní formulář. Prohlížeč z něj udělá jeden zip.
2. Formulář otevře předvyplněné issue, autor do něj zip přetáhne a odešle ho. GitHub pošle majiteli obchodu e-mail.
3. Majitel spustí **`Kontrola obchodu.cmd`**, žádost si prohlédne a schválí. Když ji zamítá, napíše důvod do issue a zavře ho.
4. Po schválení vzniknou soubory v `src/content/apps`. Stačí tlačítko **Commit a push**, issue se tím samo zavře.

Aktualizace jdou stejnou cestou. Projdou jen z účtu, který je u aplikace v `developers`. Opravený zip může autor přidat do komentáře, platí vždycky ten poslední.

| složka | co v ní je |
| --- | --- |
| `src` | web |
| `review` | aplikace Kontrola obchodu |

Pravidla formuláře jsou na jednom místě, v [`src/lib/submission.ts`](src/lib/submission.ts). Řídí se jimi web i Kontrola obchodu.

## Kontrola obchodu

Spouští se souborem **`Kontrola obchodu.cmd`** a kromě žádostí umí:

- **Přidat aplikaci z odkazu** na repo na GitHubu, i cizí. Načte texty, ikonu, obrázky a soubory z posledního vydání a před uložením je ukáže k úpravě.
- **Aktualizovat** jednu aplikaci nebo všechny. Doplní všechna vydání, která v obchodě chybí. Popis a obrázky nemění. Aplikace bez vydání na GitHubu se upravují ručně.
- **Odebrat** aplikaci z obchodu. Než dáš Commit a push, jde vrátit zpátky.
- **Recenze a komentáře** načíst z Gmailu, upravit, odpovědět na ně jako OpiKula, přidat na web nebo smazat.
- **Commit a push.** Nejdřív sestaví web, a když to nevyjde, nic neodešle. Commitne jen `src/content/apps`, `src/data/developers.json` a `src/assets/developers`.

Texty píše a překládá Claude Code, který je v počítači (`review/claude.ts`). Nemá žádné nástroje, takže texty z cizích repozitářů nemůžou nic spustit. Když je odhlášený nebo chybí, texty zůstanou v původním jazyce. GitHub se čte přes přihlášené `gh`, bez něj povolí jen 60 dotazů za hodinu.

## Recenze a komentáře

1. Člověk na stránce aplikace vyplní formulář. S hvězdičkami je to recenze, bez nich komentář.
2. Otevře se mu Gmail s hotovým mailem na adresu ze [`src/site.ts`](src/site.ts) a on ho odešle. V jeho prohlížeči je recenze na stránce vidět hned, nejdéle 7 dní.
3. Kontrola obchodu mail v části **Recenze** načte. Po přidání se uloží do `reviews.yml` ve složce aplikace a na web se dostane po **Commit a push**.

Ke čtení je potřeba heslo aplikace od Googlu. Ukládá se zašifrované mimo repozitář, v profilu uživatele Windows. Schránka se otevírá jen pro čtení. Adresa odesílatele se na web ani do repozitáře nedostane. Podobu mailu a pravidla určuje [`src/lib/review.ts`](src/lib/review.ts).

## Přidání aplikace ručně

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
| `reviews.yml` | recenze a komentáře, zapisuje je Kontrola obchodu (nepovinné) |

Obrázky můžou být i `.jpg` nebo `.webp` a zmenší se samy. Když má aplikace méně než tři screenshoty, doplní se plakáty z ikony, hesel a údajů o verzi.

### Údaje v `index.md`

| pole | význam |
| --- | --- |
| `name` | název |
| `type` | typ, možné hodnoty jsou v [`src/data/taxonomy.ts`](src/data/taxonomy.ts) |
| `developers` | kdo to udělal, klíče z [`src/data/developers.json`](src/data/developers.json) |
| `added` | den přidání do obchodu, když je pozdější než první verze (nepovinné) |
| `color` | barva, která kolem aplikace svítí, například `'#19d3ae'` |
| `tagline` | jedna věta, anglicky a česky |
| `highlights` | přesně tři krátká hesla na plakát, anglicky a česky |
| `genres`, `features` | seznamy, možné hodnoty jsou v [`src/data/taxonomy.ts`](src/data/taxonomy.ts) |
| `fromSource` | systémy, pro které se aplikace sestavuje ze zdrojového kódu |
| `repo` | odkaz na repozitář |

## Nový vývojář

Profilovku ulož do `src/assets/developers/` a přidej řádek do [`src/data/developers.json`](src/data/developers.json). `id` je číslo účtu na GitHubu, najdeš ho na `https://api.github.com/users/jmeno`.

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

- `platform` je `windows`, `android`, `linux` a další z [`src/data/taxonomy.ts`](src/data/taxonomy.ts).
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
npm test         # pravidla formuláře a zip
npm run build    # výstup v dist/
```

Kontrola obchodu má vlastní `npm install` a `npm test`. Testy používají napodobeninu GitHubu, takže nic neposílají.
