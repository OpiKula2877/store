// The window. Everything it shows comes from server.ts.
import { spawn } from 'node:child_process';
import { BrowserWindow, Menu, app, dialog, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const repo = path.join(import.meta.dirname, '..');
let window;
const front = () => {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.focus();
};

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', front);
  app.on('window-all-closed', () => app.quit());
  // Not awaited here: Electron is only ready once this file has finished loading.
  app.whenReady().then(start);
}

/** A small file of the app in the user's profile, outside the repository. */
function kept(name, pack = (text) => text, unpack = (bytes) => bytes.toString('utf8')) {
  const file = path.join(app.getPath('userData'), name);
  return {
    load() {
      try {
        return JSON.parse(unpack(fs.readFileSync(file)));
      } catch {
        return undefined;
      }
    },
    save(value) {
      if (value === undefined) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, pack(JSON.stringify(value)));
    },
  };
}

async function start() {
  Menu.setApplicationMenu(null);
  try {
    const { startReview } = await import('./server.ts');
    const { claudeFile } = await import('./claude.ts');
    const approved = kept('approved.json');
    const review = await startReview({
      repo,
      reveal: (folder) => shell.openPath(folder),
      signIn: () => {
        const claude = claudeFile();
        // Signing in may ask for a code, so it needs a window of its own.
        if (claude) spawn('cmd.exe', ['/d', '/s', '/c', `"start "Claude" "${claude}" auth login"`], { windowsVerbatimArguments: true, stdio: 'ignore' });
      },
      memory: { load: () => approved.load() ?? [], save: approved.save },
      deleted: kept('deleted-reviews.json'),
      // Windows encrypts it, so nobody else who gets the file can read the password.
      account: kept('gmail.bin', (text) => safeStorage.encryptString(text), (bytes) => safeStorage.decryptString(bytes)),
    });
    window = new BrowserWindow({
      width: 1180,
      height: 860,
      minWidth: 420,
      minHeight: 500,
      title: 'Kontrola obchodu',
      backgroundColor: '#0d0d0f',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    // Links from submissions open in the normal browser, never in this window.
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) shell.openExternal(url);
      return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (e) => {
      if (!e.url.startsWith(`${review.origin}/`)) e.preventDefault();
    });
    window.on('closed', () => (window = undefined));
    await window.loadURL(review.url);
  } catch (error) {
    dialog.showErrorBox('Kontrola obchodu se nespustila', String(error?.stack ?? error));
    app.quit();
  }
}
