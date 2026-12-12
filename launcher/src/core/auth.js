// Connexion avec un compte Microsoft (Minecraft Java) via la bibliothèque msmc.
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');
const { Auth } = require('msmc');

const ERRORS = {
  'error.gui.closed': 'Connexion annulée.',
  'error.auth.xsts.userNotFound': "Ce compte Microsoft n'a pas de profil Xbox. Connecte-toi une fois sur minecraft.net pour le créer.",
  'error.auth.xsts.bannedCountry': "Xbox Live n'est pas disponible dans le pays de ce compte.",
  'error.auth.xsts.child': 'Ce compte est un compte enfant : il doit être ajouté à une famille Microsoft par un adulte.',
  'error.auth.xsts.child.SK': 'Ce compte est un compte enfant : il doit être ajouté à une famille Microsoft par un adulte.',
  'error.auth.minecraft.entitlements': 'Ce compte ne possède pas Minecraft Java Edition.',
  'error.auth.minecraft.profile': "Ce compte n'a pas encore de profil Minecraft (pseudo). Lance une fois le launcher officiel pour le créer.",
};

function friendly(e) {
  const code = typeof e === 'string' ? e : e?.message;
  if (ERRORS[code]) return new Error(ERRORS[code]);
  if (typeof code === 'string' && code.startsWith('error.')) return new Error(`Échec de la connexion Microsoft (${code}).`);
  return e instanceof Error ? e : new Error(String(e));
}

const accountFile = () => path.join(app.getPath('userData'), 'account.json');

function saveAccount({ name, uuid, refresh }) {
  let stored = { name, uuid };
  if (safeStorage.isEncryptionAvailable()) {
    stored.refreshEnc = safeStorage.encryptString(refresh).toString('base64');
  } else {
    stored.refresh = refresh;
  }
  fs.mkdirSync(path.dirname(accountFile()), { recursive: true });
  fs.writeFileSync(accountFile(), JSON.stringify(stored, null, 2));
}

function loadAccount() {
  try {
    const data = JSON.parse(fs.readFileSync(accountFile(), 'utf8'));
    let refresh = data.refresh;
    if (data.refreshEnc) refresh = safeStorage.decryptString(Buffer.from(data.refreshEnc, 'base64'));
    if (!refresh) return null;
    return { name: data.name, uuid: data.uuid, refresh };
  } catch {
    return null;
  }
}

function logout() {
  fs.rmSync(accountFile(), { force: true });
}

async function finish(xbox) {
  const mc = await xbox.getMinecraft();
  if (!mc.profile || mc.isDemo()) throw new Error(ERRORS['error.auth.minecraft.entitlements']);
  const account = { name: mc.profile.name, uuid: mc.profile.id, token: mc.mcToken, xuid: mc.xuid, refresh: xbox.save() };
  saveAccount(account);
  return account;
}

async function login(parentWindow) {
  try {
    const auth = new Auth('select_account');
    const xbox = await auth.launch('electron', {
      width: 520,
      height: 680,
      title: 'Connexion Microsoft',
      parent: parentWindow,
      modal: true,
      autoHideMenuBar: true,
    });
    return await finish(xbox);
  } catch (e) {
    throw friendly(e);
  }
}

// Renouvelle la session au moment de jouer (le jeton Minecraft expire après 24 h).
async function refresh() {
  const saved = loadAccount();
  if (!saved) throw new Error('Tu dois te connecter avec ton compte Microsoft.');
  try {
    const auth = new Auth('none');
    const xbox = await auth.refresh(saved.refresh);
    return await finish(xbox);
  } catch (e) {
    throw new Error(`Ta session a expiré, reconnecte-toi. (${friendly(e).message})`);
  }
}

function currentAccount() {
  const a = loadAccount();
  return a ? { name: a.name, uuid: a.uuid } : null;
}

module.exports = { login, refresh, logout, currentAccount };
