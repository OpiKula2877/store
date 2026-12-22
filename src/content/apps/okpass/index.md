---
name: OKpass
type: app
developers: [opikula]
color: '#ff8a4c'
tagline:
  en: 'Encrypted passwords and notes'
  cs: 'Šifrovaná hesla a poznámky'
highlights:
  en: ['One key', 'Your data', 'Your Drive']
  cs: ['Jeden klíč', 'Tvoje data', 'Tvůj Disk']
genres: [security]
features: [encrypted, offline, openSource]
collections: [ok-apps]
fromSource: [linux, macos]
repo: https://github.com/OpiKula2877/OKpass
---

OKpass is an encrypted manager for notes and passwords. Data is encrypted on your device and saved to the `OKpass` folder on your own Google Drive.

- Password generator and strength meter
- Works without internet and uploads the changes later
- Decoy vault: a second key opens different content
- Locks itself when idle; fingerprint unlock on Android

You need a Google account and your own Google Cloud project with the Drive API turned on. The steps are in the repository. Requires Windows, or Android 7.0 or newer with Google Play services.
