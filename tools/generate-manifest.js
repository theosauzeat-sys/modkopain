#!/usr/bin/env node
// Génère pack/manifest.json : la liste de tous les fichiers du dossier pack/ (mods, configs…)
// avec leur empreinte SHA-1, pour que le launcher sache quoi télécharger.
//
// Utilisation : node tools/generate-manifest.js --base-url https://raw.githubusercontent.com/PSEUDO/DEPOT/main/pack/
// (GitHub le lance tout seul à chaque modification du dossier pack/.)

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PACK_DIR = path.join(__dirname, '..', 'pack');
const IGNORED = new Set(['pack.json', 'manifest.json', 'README.md', '.gitkeep', '.DS_Store', 'Thumbs.db', 'desktop.ini']);

function arg(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

const baseUrl = arg('--base-url');
if (!baseUrl) {
  console.error('Il manque --base-url (adresse web du dossier pack/).');
  process.exit(1);
}

function walk(dir, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (IGNORED.has(entry.name) || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walk(full, relPath));
    else if (entry.isFile() && rel) out.push({ full, relPath }); // seuls les fichiers dans des sous-dossiers sont distribués
  }
  return out;
}

const pack = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'pack.json'), 'utf8'));
const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

const files = walk(PACK_DIR).map(({ full, relPath }) => {
  const data = fs.readFileSync(full);
  return {
    path: relPath,
    url: base + relPath.split('/').map(encodeURIComponent).join('/'),
    sha1: crypto.createHash('sha1').update(data).digest('hex'),
    size: data.length,
  };
});

const big = files.filter((f) => f.size > 95 * 1024 * 1024);
if (big.length) {
  console.error(`Fichiers trop gros pour GitHub (100 Mo max) : ${big.map((f) => f.path).join(', ')}`);
  process.exit(1);
}

const manifest = {
  name: pack.name,
  minecraft: pack.minecraft,
  neoforge: pack.neoforge,
  server: pack.server,
  news: pack.news || '',
  strict: pack.strict || ['mods'],
  files,
};

fs.writeFileSync(path.join(PACK_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
const mods = files.filter((f) => f.path.startsWith('mods/')).length;
console.log(`manifest.json généré : ${files.length} fichier(s) dont ${mods} mod(s).`);
