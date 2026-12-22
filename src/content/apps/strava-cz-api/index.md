---
name: strava-cz-api
type: tool
developers: [kralicekgamer, spagy69]
added: 2026-12-22
color: '#e4572e'
tagline:
  en: 'Order school lunches from your own code'
  cs: 'Objednávání školních obědů z vlastního kódu'
highlights:
  en: ['Menu', 'Orders', 'TypeScript']
  cs: ['Jídelníček', 'Objednávky', 'TypeScript']
genres: [development]
features: [openSource]
repo: https://github.com/Spagy69/strava-cz-api
---

An unofficial TypeScript library for [strava.cz](https://www.strava.cz), the Czech system for ordering lunches in school canteens. It is a tool for developers, not an app.

```bash
npm install strava-cz-api
```

- Reads the menu, orders and cancels meals, shows account details
- No dependencies and complete types for every answer
- Runs in Node.js 18+, Bun, Deno, Cloudflare Workers and Next.js Edge
- React hooks and a command line tool

Canteens differ from each other, so some methods may need small changes for yours.
