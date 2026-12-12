// Interface du launcher.
const $ = (id) => document.getElementById(id);
const api = window.launcher;
const PLACEHOLDER_AVATAR =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Crect width='8' height='8' fill='%23262a36'/%3E%3Crect x='2' y='1' width='4' height='4' fill='%23464c5c'/%3E%3Crect x='1' y='5' width='6' height='3' fill='%23464c5c'/%3E%3C/svg%3E";

let state = { account: null, settings: null, busy: false, playing: false, configured: true, playtimeMs: 0 };

function formatPlaytime(ms) {
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min de jeu`;
  return `${h} h ${String(m).padStart(2, '0')} de jeu`;
}

function renderPlaytime() {
  const show = state.account && state.settings && state.settings.showPlaytime !== false;
  $('chip-playtime').classList.toggle('hidden', !show);
  $('playtime-text').textContent = formatPlaytime(state.playtimeMs);
}

// Les erreurs venant du processus principal arrivent avec un préfixe technique : on le retire.
function cleanError(e) {
  const msg = (e && e.message) || String(e);
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function formatBytes(n) {
  if (n > 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(1)} Go`;
  if (n > 1024 * 1024) return `${(n / 1024 / 1024).toFixed(0)} Mo`;
  return `${Math.max(0, Math.round(n / 1024))} Ko`;
}

function setProgress({ label, current, total, bytes } = {}) {
  $('progress-label').textContent = label || '';
  const bar = $('progress-fill').parentElement;
  if (total > 0 && current != null) {
    bar.classList.remove('indeterminate');
    const pct = Math.min(100, (current / total) * 100);
    $('progress-fill').style.width = `${pct}%`;
    if (bytes) $('progress-label').textContent = `${label}  ${formatBytes(current)} / ${formatBytes(total)}`;
    else $('progress-label').textContent = `${label}  ${current} / ${total}`;
  } else if (state.busy) {
    bar.classList.add('indeterminate');
  } else {
    bar.classList.remove('indeterminate');
    $('progress-fill').style.width = '0';
  }
}

function showBanner(text, type = 'error', withLogs = false) {
  const b = $('banner');
  b.className = `banner ${type === 'info' ? 'info' : ''}`;
  b.textContent = text;
  if (withLogs) {
    const btn = document.createElement('button');
    btn.className = 'secondary';
    btn.textContent = 'Ouvrir les journaux';
    btn.onclick = () => api.openFolder('logs');
    b.appendChild(document.createElement('br'));
    b.appendChild(btn);
  }
}

function hideBanner() {
  $('banner').className = 'banner hidden';
}

function renderAccount() {
  const a = state.account;
  if (a) {
    $('account-label').textContent = a.name;
    $('btn-account').textContent = 'Se déconnecter';
    api.getPlaytime(a.uuid).then((ms) => {
      state.playtimeMs = ms;
      renderPlaytime();
    });
    $('avatar').onerror = () => ($('avatar').src = PLACEHOLDER_AVATAR);
    $('avatar').src = `https://mc-heads.net/avatar/${a.uuid}/88`;
  } else {
    $('account-label').textContent = 'Pas connecté';
    $('btn-account').textContent = 'Se connecter avec Microsoft';
    $('avatar').src = PLACEHOLDER_AVATAR;
  }
  renderPlaytime();
  renderPlay();
}

function renderPlay() {
  const btn = $('btn-play');
  btn.disabled = state.busy || state.playing || !state.configured;
  btn.textContent = state.playing ? 'EN JEU' : state.busy ? '…' : state.account ? 'JOUER' : 'CONNEXION';
}

async function loadPackInfo() {
  try {
    const info = await api.packInfo();
    $('pack-name').textContent = info.name || 'Modpack Copain';
    document.title = info.name || 'Modpack Copain';
    $('chip-version').textContent = `Minecraft ${info.minecraft} · NeoForge ${info.neoforge}`;
    $('chip-mods').textContent = `${info.mods} mod${info.mods > 1 ? 's' : ''}`;
    const chip = $('chip-status');
    if (info.status.online) {
      chip.className = 'chip online';
      chip.lastElementChild.textContent = `Serveur en ligne · ${info.status.players}/${info.status.max} joueurs`;
    } else {
      chip.className = 'chip offline';
      chip.lastElementChild.textContent = 'Serveur hors ligne';
    }
    $('news').textContent = info.news || '';
  } catch (e) {
    $('chip-status').className = 'chip offline';
    $('chip-status').lastElementChild.textContent = 'Liste des mods inaccessible';
    showBanner(`Impossible de récupérer la liste des mods. Vérifie ta connexion internet.\n${cleanError(e)}`);
  }
}

async function login() {
  hideBanner();
  try {
    state.account = await api.login();
    renderAccount();
  } catch (e) {
    const msg = cleanError(e);
    if (msg !== 'Connexion annulée.') showBanner(msg);
  }
}

async function play() {
  if (!state.account) return login();
  hideBanner();
  state.busy = true;
  renderPlay();
  setProgress({ label: 'Préparation…' });
  try {
    await api.play();
  } catch (e) {
    const msg = cleanError(e);
    if (/session a expiré|dois te connecter/.test(msg)) {
      state.account = null;
      renderAccount();
    }
    showBanner(msg, 'error', true);
    setProgress({ label: 'Échec du lancement.' });
  } finally {
    state.busy = false;
    renderPlay();
  }
}

// ---------- Événements ----------

api.onProgress((p) => setProgress(p));

api.onPlaytime(({ uuid, ms }) => {
  if (state.account && state.account.uuid === uuid) {
    state.playtimeMs = ms;
    renderPlaytime();
  }
});

api.onGameState((s) => {
  state.playing = s.running;
  if (s.running) {
    setProgress({ label: 'Le jeu est lancé, amuse-toi bien !' });
  } else {
    setProgress({ label: 'Prêt à jouer.' });
    if (s.crashed) {
      showBanner(
        s.message ||
          `Le jeu s'est fermé avec une erreur (code ${s.code}).${s.quick ? '\nSouvent : pas assez de mémoire allouée ou un mod incompatible.' : ''}`,
        'error',
        true
      );
    }
    loadPackInfo();
  }
  renderPlay();
});

api.onUpdateReady((version) => {
  const b = $('banner');
  showBanner(`Une nouvelle version du launcher (${version}) est prête.`, 'info');
  const btn = document.createElement('button');
  btn.className = 'primary';
  btn.textContent = 'Redémarrer et mettre à jour';
  btn.onclick = () => api.installUpdate();
  b.appendChild(document.createElement('br'));
  b.appendChild(btn);
});

$('btn-min').onclick = () => api.windowAction('minimize');
$('btn-close').onclick = () => api.windowAction('close');
$('btn-play').onclick = play;
$('btn-account').onclick = async () => {
  if (state.account) {
    await api.logout();
    state.account = null;
    renderAccount();
  } else {
    login();
  }
};

// Réglages
function updateRamLabel() {
  const mb = Number($('ram').value);
  $('ram-value').textContent = `${(mb / 1024).toFixed(mb % 1024 ? 1 : 0)} Go`;
}
$('btn-settings').onclick = () => $('settings').classList.remove('hidden');
$('btn-settings-close').onclick = async () => {
  state.settings = await api.saveSettings({
    memoryMb: Number($('ram').value),
    hideOnLaunch: $('hide-on-launch').checked,
    javaArgs: $('java-args').value,
    showPlaytime: $('show-playtime').checked,
  });
  $('java-args').value = state.settings.javaArgs;
  renderPlaytime();
  $('settings').classList.add('hidden');
};
$('ram').oninput = updateRamLabel;
$('btn-open-game').onclick = () => api.openFolder('game');
$('btn-open-logs').onclick = () => api.openFolder('logs');
$('btn-repair').onclick = async () => {
  try {
    await api.repair();
    $('btn-repair').textContent = 'Fait : tout sera revérifié au prochain lancement';
  } catch (e) {
    $('btn-repair').textContent = cleanError(e);
  }
};

// ---------- Démarrage ----------

(async () => {
  const init = await api.init();
  state.account = init.account;
  state.settings = init.settings;
  state.configured = init.configured;
  $('app-version').textContent = `Launcher v${init.appVersion}`;
  const maxRam = Math.max(2048, Math.floor((init.totalRamMb - 1536) / 512) * 512);
  $('ram').max = String(maxRam);
  $('ram').value = String(Math.min(init.settings.memoryMb, maxRam));
  $('ram-hint').textContent = `Ton PC a ${(init.totalRamMb / 1024).toFixed(0)} Go de RAM. 6 à 8 Go conseillés pour un gros modpack.`;
  $('hide-on-launch').checked = init.settings.hideOnLaunch;
  $('show-playtime').checked = init.settings.showPlaytime !== false;
  $('java-args').value = init.settings.javaArgs || '';
  state.playtimeMs = init.playtimeMs || 0;
  updateRamLabel();
  renderAccount();
  if (!init.configured) {
    showBanner("Ce launcher n'est pas encore configuré : l'adresse de la liste des mods (config.json) est manquante.");
    return;
  }
  loadPackInfo();
})();
