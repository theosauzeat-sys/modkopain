// Processus principal Electron : fenêtre, connexion, installation et lancement du jeu.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const auth = require('./core/auth');
const { ensureJava, javaExecutable } = require('./core/java');
const { ensureVanilla, ensureNeoForge, launch } = require('./core/minecraft');
const { fetchManifest, syncPack } = require('./core/sync');
const { pingServer, ensureServerInList } = require('./core/server');


const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8'));
// Pour tester avec une autre liste de mods : variable d'environnement MODPACK_MANIFEST_URL.
if (process.env.MODPACK_MANIFEST_URL) config.manifestUrl = process.env.MODPACK_MANIFEST_URL;

// Dossier du jeu : %APPDATA%\.modpack-copain sous Windows, ~/.modpack-copain sous Linux.
const ROOT = path.join(process.platform === 'win32' ? app.getPath('appData') : os.homedir(), config.dataFolder || '.modpack-copain');
const GAME_DIR = path.join(ROOT, 'instance');
const LOG_DIR = path.join(ROOT, 'logs');
const SETTINGS_FILE = path.join(ROOT, 'launcher-settings.json');
const PLAYTIME_FILE = path.join(ROOT, 'temps-de-jeu.json');

let win = null;
let busy = false;
let gameRunning = false;
let logStream = null;

// ---------- Réglages ----------

const totalRamMb = Math.floor(os.totalmem() / 1024 / 1024);
const defaultMemory = Math.max(2048, Math.min(6144, Math.floor((totalRamMb * 0.5) / 512) * 512));

const DEFAULT_SETTINGS = { memoryMb: defaultMemory, hideOnLaunch: true, javaArgs: '', showPlaytime: true };

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

// Découpe le texte des arguments Java en respectant les guillemets : -Dx="a b" devient -Dx=a b.
function parseJavaArgs(text) {
  const tokens = (text || '').match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  return tokens.map((t) => t.replace(/"([^"]*)"|'([^']*)'/g, (_m, a, b) => (a ?? b)));
}

// ---------- Temps de jeu (compté par compte Minecraft, sur ce PC) ----------

function loadPlaytime() {
  try {
    return JSON.parse(fs.readFileSync(PLAYTIME_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function addPlaytime(uuid, ms) {
  if (!uuid || ms <= 0) return 0;
  const all = loadPlaytime();
  all[uuid] = (all[uuid] || 0) + ms;
  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(PLAYTIME_FILE, JSON.stringify(all, null, 2));
  return all[uuid];
}

function getPlaytime(uuid) {
  return (uuid && loadPlaytime()[uuid]) || 0;
}

function saveSettings(s) {
  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2));
}

// ---------- Journal ----------

function openLog() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  if (logStream) logStream.end();
  logStream = fs.createWriteStream(path.join(LOG_DIR, 'dernier-lancement.log'), { flags: 'w' });
}

function log(text) {
  if (logStream) logStream.write(text);
}

// ---------- Fenêtre ----------

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  win = new BrowserWindow({
    width: 980,
    height: 620,
    resizable: false,
    maximizable: false,
    frame: false,
    backgroundColor: '#0f1117',
    title: 'Modpack Copain',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Les liens externes s'ouvrent dans le navigateur.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------- Mises à jour automatiques du launcher ----------

function setupAutoUpdate() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-downloaded', (info) => send('update-ready', info.version));
    autoUpdater.checkForUpdates().catch(() => {});
  } catch {}
}

ipcMain.handle('install-update', () => {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.quitAndInstall();
});

// ---------- IPC ----------

ipcMain.handle('init', () => ({
  account: auth.currentAccount(),
  playtimeMs: getPlaytime(auth.currentAccount()?.uuid),
  settings: loadSettings(),
  appVersion: app.getVersion(),
  totalRamMb,
  configured: !config.manifestUrl.includes('TON-PSEUDO'),
}));

ipcMain.handle('pack-info', async () => {
  const manifest = await fetchManifest(config.manifestUrl);
  const mods = manifest.files.filter((f) => f.path.startsWith('mods/')).length;
  let status = { online: false };
  if (manifest.server?.host) status = await pingServer(manifest.server.host, Number(manifest.server.port) || 25565);
  return {
    name: manifest.name,
    minecraft: manifest.minecraft,
    neoforge: manifest.neoforge,
    server: manifest.server,
    news: manifest.news || null,
    mods,
    status,
  };
});

ipcMain.handle('login', async () => {
  const a = await auth.login(win);
  return { name: a.name, uuid: a.uuid };
});

ipcMain.handle('get-playtime', (_e, uuid) => getPlaytime(uuid));

ipcMain.handle('logout', () => auth.logout());

ipcMain.handle('save-settings', (_e, s) => {
  const merged = { ...loadSettings(), ...s };
  merged.memoryMb = Math.max(1024, Math.min(totalRamMb - 1024, Number(merged.memoryMb) || defaultMemory));
  merged.javaArgs = String(merged.javaArgs || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 2000);
  merged.showPlaytime = merged.showPlaytime !== false;
  saveSettings(merged);
  return merged;
});

ipcMain.handle('open-folder', (_e, which) => {
  const target = which === 'logs' ? LOG_DIR : GAME_DIR;
  fs.mkdirSync(target, { recursive: true });
  return shell.openPath(target);
});

ipcMain.handle('repair', () => {
  if (busy || gameRunning) throw new Error('Impossible pendant une installation ou une partie.');
  // On supprime les fichiers de version et le marqueur Java : tout sera revérifié au prochain lancement.
  fs.rmSync(path.join(ROOT, 'versions'), { recursive: true, force: true });
  fs.rmSync(path.join(ROOT, 'cache'), { recursive: true, force: true });
  if (fs.existsSync(path.join(ROOT, 'runtime'))) {
    for (const d of fs.readdirSync(path.join(ROOT, 'runtime'))) fs.rmSync(path.join(ROOT, 'runtime', d, '.installed'), { force: true });
  }
  return true;
});

ipcMain.on('window', (_e, action) => {
  if (!win) return;
  if (action === 'minimize') win.minimize();
  if (action === 'close') win.close();
});

ipcMain.handle('play', async () => {
  if (busy || gameRunning) return;
  busy = true;
  openLog();
  const progress = (p) => send('progress', p);
  const settings = loadSettings();
  try {
    progress({ label: 'Récupération de la liste des mods…' });
    const manifest = await fetchManifest(config.manifestUrl);
    log(`[launcher] Modpack : ${manifest.name} — MC ${manifest.minecraft} / NeoForge ${manifest.neoforge}\n`);

    progress({ label: 'Connexion à ton compte…' });
    const account = await auth.refresh();

    const vanilla = await ensureVanilla(ROOT, manifest.minecraft, progress);
    const javaDir = await ensureJava(ROOT, vanilla.javaVersion?.component || 'java-runtime-delta', progress);
    const versionId = await ensureNeoForge(ROOT, manifest.minecraft, manifest.neoforge, javaExecutable(javaDir, { console: true }), progress, log);

    await syncPack(manifest, GAME_DIR, progress, log);

    const server = manifest.server?.host ? { host: manifest.server.host, port: Number(manifest.server.port) || 25565 } : null;
    if (server) ensureServerInList(GAME_DIR, manifest.name || 'Serveur', server.host, server.port);

    progress({ label: 'Lancement du jeu…' });
    const proc = await launch({
      root: ROOT,
      gameDir: GAME_DIR,
      mcVersion: manifest.minecraft,
      versionId,
      javaExe: javaExecutable(javaDir),
      account,
      memoryMb: settings.memoryMb,
      extraJvmArgs: parseJavaArgs(settings.javaArgs),
      server,
      appVersion: app.getVersion(),
      log,
    });

    gameRunning = true;
    const startedAt = Date.now();
    // Temps de jeu : enregistré chaque minute (pour ne rien perdre si le PC s'éteint d'un coup).
    let lastTick = startedAt;
    const tick = () => {
      const now = Date.now();
      const total = addPlaytime(account.uuid, now - lastTick);
      lastTick = now;
      send('playtime', { uuid: account.uuid, ms: total });
    };
    const playtimeTimer = setInterval(tick, 60000);
    proc.stdout.on('data', (d) => log(d.toString()));
    proc.stderr.on('data', (d) => log(d.toString()));
    send('game-state', { running: true });
    if (settings.hideOnLaunch) setTimeout(() => gameRunning && win && win.hide(), 4000);

    proc.on('close', (code) => {
      clearInterval(playtimeTimer);
      tick();
      gameRunning = false;
      log(`\n[launcher] Le jeu s'est arrêté (code ${code}).\n`);
      if (win && !win.isDestroyed()) win.show();
      const crashed = code !== 0 && code !== null;
      send('game-state', { running: false, crashed, code, quick: Date.now() - startedAt < 60000 });
    });
    proc.on('error', (e) => {
      clearInterval(playtimeTimer);
      gameRunning = false;
      if (win && !win.isDestroyed()) win.show();
      send('game-state', { running: false, crashed: true, message: e.message });
    });
  } catch (e) {
    log(`\n[launcher] ERREUR : ${e.stack || e}\n`);
    throw new Error(e.message || String(e));
  } finally {
    busy = false;
  }
});

// ---------- Application ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    createWindow();
    setupAutoUpdate();
  });
  app.on('window-all-closed', () => app.quit());
}
