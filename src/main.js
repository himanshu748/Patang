// Patang main process: one window, the SmartSpectra IPC bridge and a tiny key store.
const { app, BrowserWindow, ipcMain, session, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { bindSmartSpectraIpc } = require('@smartspectra/node-sdk/main');

const DEMO = process.argv.includes('--demo');
const keyFile = () => path.join(app.getPath('userData'), 'presage-key.bin');

function readKey() {
  if (process.env.PRESAGE_API_KEY) return process.env.PRESAGE_API_KEY.trim();
  try {
    const raw = fs.readFileSync(keyFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : '';
  } catch {
    return '';
  }
}

ipcMain.handle('patang:config', () => {
  const apiKey = readKey();
  return { demo: DEMO, autoplay: process.env.PATANG_AUTOPLAY === '1', apiKey, keySource: process.env.PRESAGE_API_KEY ? 'env' : apiKey ? 'saved' : 'none' };
});

ipcMain.handle('patang:saveKey', (_e, key) => {
  const clean = String(key || '').trim();
  if (!clean) return { saved: false, reason: 'empty' };
  if (!safeStorage.isEncryptionAvailable()) return { saved: false, reason: 'no-keychain' };
  fs.mkdirSync(path.dirname(keyFile()), { recursive: true });
  fs.writeFileSync(keyFile(), safeStorage.encryptString(clean), { mode: 0o600 });
  return { saved: true };
});

ipcMain.handle('patang:forget', () => {
  try { fs.rmSync(keyFile(), { force: true }); } catch {}
  return { forgotten: true };
});

ipcMain.handle('patang:openExternal', (_e, which) => {
  const links = {
    key: 'https://physiology.presagetech.com/auth/register',
    privacy: 'https://presagetech.com/docs/smartspectra-sdk/telemetry-and-privacy',
  };
  if (links[which]) shell.openExternal(links[which]);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#1b1033',
    title: 'Patang',
    webPreferences: {
      preload: path.join(__dirname, '..', 'dist', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  bindSmartSpectraIpc(win);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Never navigate away from the bundled page.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Dev aid: PATANG_SNAPSHOT=dir saves screenshots at set times, then quits (used for README images).
  if (process.env.PATANG_SNAPSHOT) {
    const dir = process.env.PATANG_SNAPSHOT;
    win.webContents.on('console-message', (_e, level, message) => console.log('[renderer]', message));
    fs.mkdirSync(dir, { recursive: true });
    const times = (process.env.PATANG_SNAPSHOT_AT || '2,15,40').split(',').map(Number);
    times.forEach((sec, i) => setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(dir, `shot-${String(i + 1).padStart(2, '0')}-${sec}s.png`), img.toPNG());
      if (i === times.length - 1) app.quit();
    }, sec * 1000));
  }
}

app.whenReady().then(() => {
  // Camera only, and only for our own bundled page.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    callback(permission === 'media' && url.startsWith('file://'));
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
