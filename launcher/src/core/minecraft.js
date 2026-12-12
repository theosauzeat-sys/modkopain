// Installation de Minecraft (vanilla + NeoForge) et construction de la commande de lancement.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { fetchJson, downloadAll, downloadFile, isValid } = require('./download');

const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const ASSETS_URL = 'https://resources.download.minecraft.net';
const NEOFORGE_MAVEN = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';

// ---------- Règles (OS / fonctionnalités) des fichiers de version ----------

function osName() {
  return process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
}

function ruleAllows(rules, features = {}) {
  if (!rules || !rules.length) return true;
  let allowed = false;
  for (const rule of rules) {
    let match = true;
    if (rule.os) {
      if (rule.os.name && rule.os.name !== osName()) match = false;
      if (rule.os.arch && rule.os.arch !== (process.arch === 'ia32' ? 'x86' : process.arch)) match = false;
      if (rule.os.version) {
        try {
          if (!new RegExp(rule.os.version).test(os.release())) match = false;
        } catch {}
      }
    }
    if (rule.features) {
      for (const [k, v] of Object.entries(rule.features)) if (Boolean(features[k]) !== v) match = false;
    }
    if (match) allowed = rule.action === 'allow';
  }
  return allowed;
}

// "groupe:artefact:version[:classifier][@ext]" -> chemin dans libraries/
function mavenPath(name) {
  let ext = 'jar';
  let coords = name;
  const at = name.indexOf('@');
  if (at !== -1) {
    ext = name.slice(at + 1);
    coords = name.slice(0, at);
  }
  const [group, artifact, version, classifier] = coords.split(':');
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`;
  return path.join(...group.split('.'), artifact, version, file);
}

function libraryKey(name) {
  const p = name.split('@')[0].split(':');
  return `${p[0]}:${p[1]}${p[3] ? `:${p[3]}` : ''}`;
}

function libraryFile(root, lib) {
  const rel = lib.downloads?.artifact?.path || mavenPath(lib.name);
  return path.join(root, 'libraries', rel);
}

// Fusionne une version NeoForge avec la version vanilla dont elle hérite.
function mergeVersions(child, parent) {
  const seen = new Set();
  const libraries = [];
  for (const lib of [...(child.libraries || []), ...(parent.libraries || [])]) {
    const key = libraryKey(lib.name);
    if (seen.has(key)) continue;
    seen.add(key);
    libraries.push(lib);
  }
  return {
    ...parent,
    ...child,
    id: child.id,
    mainClass: child.mainClass || parent.mainClass,
    libraries,
    arguments: {
      game: [...(parent.arguments?.game || []), ...(child.arguments?.game || [])],
      jvm: [...(parent.arguments?.jvm || []), ...(child.arguments?.jvm || [])],
    },
    assetIndex: parent.assetIndex,
    assets: parent.assets,
    downloads: parent.downloads,
    javaVersion: child.javaVersion || parent.javaVersion,
  };
}

// ---------- Vanilla ----------

async function ensureVanilla(root, mcVersion, progress) {
  progress({ label: `Préparation de Minecraft ${mcVersion}…` });
  const versionDir = path.join(root, 'versions', mcVersion);
  const jsonPath = path.join(versionDir, `${mcVersion}.json`);

  let version;
  try {
    version = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
  } catch {
    const manifest = await fetchJson(VERSION_MANIFEST);
    const entry = manifest.versions.find((v) => v.id === mcVersion);
    if (!entry) throw new Error(`Version de Minecraft introuvable : ${mcVersion}`);
    await downloadFile(entry.url, jsonPath, { sha1: entry.sha1 });
    version = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
  }

  const files = [];
  const client = version.downloads.client;
  files.push({ url: client.url, dest: path.join(versionDir, `${mcVersion}.jar`), sha1: client.sha1, size: client.size, mode: 'size' });

  for (const lib of version.libraries) {
    if (!ruleAllows(lib.rules)) continue;
    const a = lib.downloads?.artifact;
    if (a?.url) files.push({ url: a.url, dest: path.join(root, 'libraries', a.path), sha1: a.sha1, size: a.size, mode: 'size' });
  }

  // Index des ressources (sons, langues, textures…)
  const ai = version.assetIndex;
  const indexPath = path.join(root, 'assets', 'indexes', `${ai.id}.json`);
  if (!(await isValid(indexPath, { sha1: ai.sha1 }))) await downloadFile(ai.url, indexPath, { sha1: ai.sha1 });
  const assetIndex = JSON.parse(await fsp.readFile(indexPath, 'utf8'));
  for (const { hash, size } of Object.values(assetIndex.objects)) {
    const sub = hash.slice(0, 2);
    files.push({ url: `${ASSETS_URL}/${sub}/${hash}`, dest: path.join(root, 'assets', 'objects', sub, hash), sha1: hash, size, mode: 'size' });
  }

  await downloadAll(files, {
    onCheck: (c, t) => progress({ label: 'Vérification des fichiers de Minecraft…', current: c, total: t }),
    onProgress: (d, t, n) => progress({ label: `Téléchargement de Minecraft (${n} fichiers)…`, current: d, total: t, bytes: true }),
  });
  return version;
}

// ---------- NeoForge ----------

async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

async function findNeoForgeVersionId(root, nfVersion) {
  const expected = `neoforge-${nfVersion}`;
  const dir = path.join(root, 'versions');
  if (fs.existsSync(path.join(dir, expected, `${expected}.json`))) return expected;
  const entries = await fsp.readdir(dir).catch(() => []);
  return entries.find((e) => e.includes('neoforge') && e.includes(nfVersion) && fs.existsSync(path.join(dir, e, `${e}.json`)));
}

async function neoForgeLooksComplete(root, id) {
  try {
    const json = await readJson(path.join(root, 'versions', id, `${id}.json`));
    for (const lib of json.libraries || []) {
      if (ruleAllows(lib.rules) && !fs.existsSync(libraryFile(root, lib))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function ensureNeoForge(root, mcVersion, nfVersion, javaConsole, progress, log) {
  let id = await findNeoForgeVersionId(root, nfVersion);
  if (id && (await neoForgeLooksComplete(root, id))) return id;

  progress({ label: `Téléchargement de NeoForge ${nfVersion}…` });
  const installer = path.join(root, 'cache', `neoforge-${nfVersion}-installer.jar`);
  if (!fs.existsSync(installer)) {
    await downloadFile(`${NEOFORGE_MAVEN}/${nfVersion}/neoforge-${nfVersion}-installer.jar`, installer);
  }

  // L'installeur exige un fichier de profils du launcher officiel dans le dossier cible.
  const profiles = path.join(root, 'launcher_profiles.json');
  if (!fs.existsSync(profiles)) await fsp.writeFile(profiles, JSON.stringify({ profiles: {} }, null, 2));

  progress({ label: 'Installation de NeoForge… (1 à 2 minutes la première fois)' });
  const output = [];
  await new Promise((resolve, reject) => {
    const proc = spawn(javaConsole, ['-jar', installer, '--install-client', root], { cwd: path.join(root, 'cache'), windowsHide: true });
    const onData = (d) => {
      const text = d.toString();
      output.push(text);
      if (output.length > 400) output.shift();
      log(text);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`L'installation de NeoForge a échoué (code ${code}).\n${output.join('').slice(-1500)}`));
    });
  });

  id = await findNeoForgeVersionId(root, nfVersion);
  if (!id) throw new Error("NeoForge semble installé mais son fichier de version est introuvable.");
  return id;
}

// ---------- Lancement ----------

function extractNatives(root, libraries, nativesDir) {
  fs.mkdirSync(nativesDir, { recursive: true });
  // Uniquement les natives de l'architecture du PC (ex. natives-windows pour du 64 bits classique).
  const archSuffix = process.arch === 'arm64' ? '-arm64' : process.arch === 'ia32' ? '-x86' : '';
  const wanted = `natives-${osName() === 'osx' ? 'macos' : osName()}${archSuffix}`;
  for (const lib of libraries) {
    const classifier = lib.name.split('@')[0].split(':')[3] || '';
    if (classifier !== wanted || !ruleAllows(lib.rules)) continue;
    const file = libraryFile(root, lib);
    if (!fs.existsSync(file)) continue;
    try {
      const zip = new AdmZip(file);
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory || entry.entryName.startsWith('META-INF')) continue;
        if (!/\.(dll|so|dylib|jnilib)$/i.test(entry.entryName)) continue;
        const out = path.join(nativesDir, path.basename(entry.entryName));
        if (!fs.existsSync(out)) fs.writeFileSync(out, entry.getData());
      }
    } catch {}
  }
}

// Format des fichiers @argfile de Java : entre guillemets, \\ et \" sont échappés.
function quoteArgFile(arg) {
  return `"${arg.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function substitute(value, vars) {
  return value.replace(/\$\{([^}]+)\}/g, (m, key) => (key in vars ? vars[key] : m));
}

function collectArgs(list, vars, features) {
  const out = [];
  for (const arg of list || []) {
    if (typeof arg === 'string') {
      out.push(substitute(arg, vars));
    } else if (ruleAllows(arg.rules, features)) {
      const values = Array.isArray(arg.value) ? arg.value : [arg.value];
      for (const v of values) out.push(substitute(v, vars));
    }
  }
  return out;
}

/**
 * Prépare et lance le jeu. Renvoie le processus Java.
 */
async function launch({ root, gameDir, mcVersion, versionId, javaExe, account, memoryMb, extraJvmArgs = [], server, appVersion, log }) {
  const vanilla = await readJson(path.join(root, 'versions', mcVersion, `${mcVersion}.json`));
  const child = await readJson(path.join(root, 'versions', versionId, `${versionId}.json`));
  const version = child.inheritsFrom ? mergeVersions(child, vanilla) : vanilla;

  // Comme le launcher officiel : le jar du jeu est copié sous le nom de la version lancée.
  const baseJar = path.join(root, 'versions', mcVersion, `${mcVersion}.jar`);
  const gameJar = path.join(root, 'versions', versionId, `${versionId}.jar`);
  if (versionId !== mcVersion) {
    const a = await fsp.stat(baseJar);
    const b = await fsp.stat(gameJar).catch(() => null);
    if (!b || b.size !== a.size) await fsp.copyFile(baseJar, gameJar);
  }

  const nativesDir = path.join(root, 'versions', versionId, 'natives');
  extractNatives(root, version.libraries, nativesDir);

  const classpath = [];
  const seenPaths = new Set();
  for (const lib of version.libraries) {
    if (!ruleAllows(lib.rules)) continue;
    const file = libraryFile(root, lib);
    if (seenPaths.has(file)) continue;
    if (!fs.existsSync(file)) {
      log(`[launcher] Bibliothèque manquante ignorée : ${file}\n`);
      continue;
    }
    seenPaths.add(file);
    classpath.push(file);
  }
  classpath.push(gameJar);

  const vars = {
    auth_player_name: account.name,
    version_name: version.id,
    game_directory: gameDir,
    assets_root: path.join(root, 'assets'),
    assets_index_name: version.assetIndex.id,
    auth_uuid: account.uuid,
    auth_access_token: account.token,
    auth_session: account.token,
    clientid: '',
    auth_xuid: account.xuid || '',
    user_type: 'msa',
    user_properties: '{}',
    version_type: 'release',
    natives_directory: nativesDir,
    launcher_name: 'ModpackCopain',
    launcher_version: appVersion,
    classpath: classpath.join(path.delimiter),
    classpath_separator: path.delimiter,
    library_directory: path.join(root, 'libraries'),
    quickPlayMultiplayer: server ? `${server.host}:${server.port}` : '',
    quick_play_multiplayer: server ? `${server.host}:${server.port}` : '',
  };
  const features = {
    is_demo_user: false,
    has_custom_resolution: false,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_realms: false,
    is_quick_play_multiplayer: Boolean(server),
  };

  // Les arguments perso du joueur viennent après la mémoire : un -Xmx perso l'emporte donc sur le curseur.
  const jvmArgs = [
    `-Xmx${memoryMb}M`,
    `-Xms${Math.min(1024, memoryMb)}M`,
    ...extraJvmArgs,
    ...collectArgs(version.arguments.jvm, vars, features),
  ];
  const gameArgs = collectArgs(version.arguments.game, vars, features);

  // Les arguments Java (dont le très long classpath) passent par un fichier @argfile :
  // Windows limite la longueur d'une ligne de commande. Le jeton de connexion reste hors du fichier.
  const argFile = path.join(root, 'cache', 'jvm-args.txt');
  await fsp.mkdir(path.dirname(argFile), { recursive: true });
  await fsp.writeFile(argFile, jvmArgs.map(quoteArgFile).join('\n'));
  const args = [`@${argFile}`, version.mainClass, ...gameArgs];

  const safe = gameArgs.map((a) => (a === account.token ? '***' : a));
  log(`[launcher] JVM : ${jvmArgs.join(' ')}\n[launcher] ${javaExe} @jvm-args.txt ${version.mainClass} ${safe.join(' ')}\n`);

  await fsp.mkdir(gameDir, { recursive: true });
  return spawn(javaExe, args, { cwd: gameDir, windowsHide: false });
}

module.exports = { ensureVanilla, ensureNeoForge, launch, ruleAllows, mavenPath, mergeVersions, collectArgs, quoteArgFile };
