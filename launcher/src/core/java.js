// Installe Java automatiquement depuis les serveurs officiels de Mojang (le même Java que le launcher officiel).
const fsp = require('fs').promises;
const path = require('path');
const { fetchJson, downloadAll } = require('./download');

const RUNTIME_INDEX =
  'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

function platformKey() {
  const arch = process.arch;
  if (process.platform === 'win32') return arch === 'arm64' ? 'windows-arm64' : arch === 'ia32' ? 'windows-x86' : 'windows-x64';
  if (process.platform === 'darwin') return arch === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  return arch === 'ia32' ? 'linux-i386' : 'linux';
}

function javaExecutable(runtimeDir, { console = false } = {}) {
  if (process.platform === 'win32') return path.join(runtimeDir, 'bin', console ? 'java.exe' : 'javaw.exe');
  if (process.platform === 'darwin') return path.join(runtimeDir, 'jre.bundle', 'Contents', 'Home', 'bin', 'java');
  return path.join(runtimeDir, 'bin', 'java');
}

/**
 * Garantit que le Java demandé (ex. "java-runtime-delta" = Java 21) est installé.
 * Renvoie le dossier du runtime.
 */
async function ensureJava(root, component, progress) {
  const runtimeDir = path.join(root, 'runtime', component);
  const marker = path.join(runtimeDir, '.installed');

  progress({ label: 'Vérification de Java…' });
  const index = await fetchJson(RUNTIME_INDEX);
  const entries = (index[platformKey()] || {})[component];
  if (!entries || !entries.length) throw new Error(`Java (${component}) n'est pas disponible pour ce système.`);
  const manifest = await fetchJson(entries[0].manifest.url);

  // Si déjà installé avec la même version, on ne revérifie que la taille des fichiers.
  let installedVersion = null;
  try {
    installedVersion = (await fsp.readFile(marker, 'utf8')).trim();
  } catch {}
  const wanted = entries[0].version.name;

  const files = [];
  const links = [];
  const executables = [];
  for (const [rel, info] of Object.entries(manifest.files)) {
    const dest = path.join(runtimeDir, rel);
    if (info.type === 'directory') {
      await fsp.mkdir(dest, { recursive: true });
    } else if (info.type === 'file') {
      const raw = info.downloads.raw;
      files.push({ url: raw.url, dest, sha1: raw.sha1, size: raw.size, mode: installedVersion === wanted ? 'size' : 'sha1' });
      if (info.executable) executables.push(dest);
    } else if (info.type === 'link') {
      links.push({ dest, target: info.target });
    }
  }

  await downloadAll(files, {
    onCheck: (c, t) => progress({ label: 'Vérification de Java…', current: c, total: t }),
    onProgress: (d, t) => progress({ label: 'Téléchargement de Java…', current: d, total: t, bytes: true }),
  });

  if (process.platform !== 'win32') {
    for (const f of executables) await fsp.chmod(f, 0o755).catch(() => {});
    for (const l of links) {
      await fsp.rm(l.dest, { force: true });
      await fsp.mkdir(path.dirname(l.dest), { recursive: true });
      await fsp.symlink(l.target, l.dest).catch(() => {});
    }
  }
  await fsp.writeFile(marker, wanted);
  return runtimeDir;
}

module.exports = { ensureJava, javaExecutable };
