// Synchronisation du modpack : télécharge la liste en ligne et met les mods/configs à jour.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { fetchJson, downloadAll } = require('./download');

async function fetchManifest(url) {
  // Paramètre anti-cache : on veut toujours la dernière liste.
  const sep = url.includes('?') ? '&' : '?';
  const manifest = await fetchJson(`${url}${sep}t=${Date.now()}`);
  if (!manifest.minecraft || !manifest.neoforge || !Array.isArray(manifest.files)) {
    throw new Error('La liste des mods en ligne est invalide (manifest.json).');
  }
  return manifest;
}

function insideDir(base, rel) {
  const full = path.resolve(base, rel);
  const root = path.resolve(base) + path.sep;
  return full.startsWith(root) ? full : null;
}

async function syncPack(manifest, gameDir, progress, log) {
  const wanted = new Set();
  const items = [];
  for (const f of manifest.files) {
    const dest = insideDir(gameDir, f.path);
    if (!dest) continue; // chemin suspect : ignoré
    wanted.add(path.normalize(dest));
    items.push({ url: f.url, dest, sha1: f.sha1, size: f.size, mode: 'sha1' });
  }

  // Dossiers "stricts" : tout fichier qui n'est pas dans la liste est supprimé (ex. mods/).
  let removed = 0;
  for (const dir of manifest.strict || ['mods']) {
    const full = insideDir(gameDir, dir);
    if (!full) continue;
    await fsp.mkdir(full, { recursive: true });
    for (const entry of await fsp.readdir(full, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.normalize(path.join(full, entry.name));
      if (!wanted.has(file)) {
        await fsp.rm(file, { force: true });
        removed++;
        log(`[sync] Supprimé : ${path.relative(gameDir, file)}\n`);
      }
    }
  }

  const downloaded = await downloadAll(items, {
    concurrency: 8,
    onCheck: (c, t) => progress({ label: 'Vérification des mods…', current: c, total: t }),
    onProgress: (d, t, n) => progress({ label: `Mise à jour des mods (${n} fichiers)…`, current: d, total: t, bytes: true }),
  });
  log(`[sync] ${downloaded} fichier(s) téléchargé(s), ${removed} supprimé(s).\n`);
  return { downloaded, removed };
}

module.exports = { fetchManifest, syncPack };
