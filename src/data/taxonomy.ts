// Every genre, feature and collection an app can use, with its label in both languages.
// To add a new one, add a line here and then use its key in the app's index.md.

type Label = { en: string; cs: string };

export const PLATFORM_LABELS = {
  android: { en: 'Android', cs: 'Android' },
  windows: { en: 'Windows', cs: 'Windows' },
  linux: { en: 'Linux', cs: 'Linux' },
  macos: { en: 'macOS', cs: 'macOS' },
  ios: { en: 'iOS', cs: 'iOS' },
  web: { en: 'Web', cs: 'Web' },
  node: { en: 'Node.js', cs: 'Node.js' },
} satisfies Record<string, Label>;

export const TYPES = {
  app: { en: 'App', cs: 'Aplikace' },
  game: { en: 'Game', cs: 'Hra' },
  tool: { en: 'Tool', cs: 'Nástroj' },
  mod: { en: 'Game mod', cs: 'Mod do hry' },
} satisfies Record<string, Label>;

export const GENRES = {
  communication: { en: 'Communication', cs: 'Komunikace' },
  development: { en: 'For developers', cs: 'Pro vývojáře' },
  finance: { en: 'Finance and sales', cs: 'Finance a prodej' },
  gaming: { en: 'Game servers', cs: 'Herní servery' },
  media: { en: 'Music and photos', cs: 'Hudba a fotky' },
  mods: { en: 'Mods and extras', cs: 'Mody a doplňky' },
  productivity: { en: 'Productivity', cs: 'Organizace' },
  security: { en: 'Security', cs: 'Zabezpečení' },
  shopping: { en: 'Shopping', cs: 'Nakupování' },
  text: { en: 'Text game', cs: 'Textová hra' },
  tools: { en: 'Tools', cs: 'Nástroje' },
  leisure: { en: 'Trips and leisure', cs: 'Výlety a volný čas' },
} satisfies Record<string, Label>;

export const FEATURES = {
  offline: { en: 'Works offline', cs: 'Funguje offline' },
  noAccount: { en: 'No account', cs: 'Bez účtu' },
  noAds: { en: 'No ads', cs: 'Bez reklam' },
  encrypted: { en: 'Encrypted', cs: 'Šifrované' },
  openSource: { en: 'Open source', cs: 'Otevřený kód' },
} satisfies Record<string, Label>;

export const COLLECTIONS = {
  'ok-apps': {
    en: 'OK apps',
    cs: 'OK aplikace',
    text: {
      en: 'Chat, passwords and photos that stay on your side.',
      cs: 'Chat, hesla a fotky, které zůstanou u tebe.',
    },
  },
  sellers: {
    en: 'For sellers',
    cs: 'Pro prodejce',
    text: {
      en: 'Who paid, who owes and what is left in stock.',
      cs: 'Kdo zaplatil, kdo dluží a co zbývá na skladě.',
    },
  },
  'my-summer-car': {
    en: 'My Summer Car and My Winter Car',
    cs: 'My Summer Car a My Winter Car',
    text: {
      en: 'Mods, tools and patch notes for both games.',
      cs: 'Mody, nástroje a seznam změn pro obě hry.',
    },
  },
  players: {
    en: 'For players',
    cs: 'Pro hráče',
    text: {
      en: 'Something to play and somewhere to play it.',
      cs: 'Něco na hraní a kde si zahrát s ostatními.',
    },
  },
} satisfies Record<string, Label & { text: Label }>;

export const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export type Platform = keyof typeof PLATFORM_LABELS;
export type AppType = keyof typeof TYPES;
export type Genre = keyof typeof GENRES;
export type Feature = keyof typeof FEATURES;
export type Collection = keyof typeof COLLECTIONS;
