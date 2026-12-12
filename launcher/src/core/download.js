// Téléchargements : fichiers, JSON, vérification SHA-1, téléchargements en parallèle.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const UA = 'ModpackCopainLauncher/1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

// mode 'sha1' : vérifie le contenu ; mode 'size' : vérifie juste la taille (plus rapide).
async function isValid(file, { sha1, size, mode = 'sha1' } = {}) {
  let st;
  try {
    st = await fsp.stat(file);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  if (size != null && st.size !== size) return false;
  if (mode === 'size' && size != null) return true;
  if (!sha1) return true;
  return (await sha1File(file)) === sha1.toLowerCase();
}

async function fetchWithRetry(url, retries = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
      return res;
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(800 * attempt);
    }
  }
  throw lastErr;
}

async function fetchJson(url) {
  const res = await fetchWithRetry(url);
  return res.json();
}

async function downloadFile(url, dest, { sha1, retries = 3, onBytes } = {}) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    let received = 0;
    try {
      const res = await fetchWithRetry(url, 1);
      const body = Readable.fromWeb(res.body);
      body.on('data', (chunk) => {
        received += chunk.length;
        if (onBytes) onBytes(chunk.length);
      });
      await pipeline(body, fs.createWriteStream(tmp));
      if (sha1) {
        const got = await sha1File(tmp);
        if (got !== sha1.toLowerCase()) throw new Error(`Fichier corrompu : ${path.basename(dest)}`);
      }
      await fsp.rename(tmp, dest);
      return;
    } catch (e) {
      lastErr = e;
      if (onBytes && received) onBytes(-received);
      await fsp.rm(tmp, { force: true });
      if (attempt < retries) await sleep(1000 * attempt);
    }
  }
  throw lastErr;
}

// Exécute fn sur chaque élément avec au plus `concurrency` en parallèle.
async function pool(items, concurrency, fn) {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const i = index++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

/**
 * Télécharge une liste de fichiers { url, dest, sha1?, size?, mode? } en ne prenant
 * que ceux qui manquent ou sont abîmés. onProgress(fait, total) en octets.
 */
async function downloadAll(items, { concurrency = 16, onProgress, onCheck } = {}) {
  const todo = [];
  let checked = 0;
  await pool(items, 32, async (item) => {
    if (!(await isValid(item.dest, item))) todo.push(item);
    checked++;
    if (onCheck) onCheck(checked, items.length);
  });
  if (!todo.length) return 0;

  const total = todo.reduce((s, it) => s + (it.size || 0), 0);
  let done = 0;
  const report = () => onProgress && onProgress(done, total, todo.length);
  report();
  await pool(todo, concurrency, async (item) => {
    await downloadFile(item.url, item.dest, {
      sha1: item.sha1,
      onBytes: (n) => {
        done += n;
        report();
      },
    });
  });
  return todo.length;
}

module.exports = { sha1File, isValid, fetchJson, fetchWithRetry, downloadFile, downloadAll, pool };
