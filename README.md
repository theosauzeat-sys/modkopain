# Modpack Copain : le launcher du serveur

Un launcher à toi pour jouer entre potes sur ton serveur NeoForge 1.21.1.
Tes amis l'installent, se connectent avec leur compte Microsoft et cliquent sur **JOUER**. Le launcher
installe tout seul Java, Minecraft, NeoForge et **exactement les mods du serveur**, puis les envoie directement sur le serveur.

Toi, pour ajouter ou enlever un mod, tu déposes ou supprimes un fichier `.jar` sur GitHub. C'est tout.

---

## Ce qu'il y a dans ce dossier

| Dossier / fichier | À quoi ça sert |
|---|---|
| `pack/mods/` | **Les mods que tes potes recevront.** Mets-y les `.jar`. |
| `pack/config/` | (Facultatif) des fichiers de config à imposer à tout le monde. |
| `pack/pack.json` | Nom du modpack, version de NeoForge, adresse du serveur, message d'accueil. |
| `pack/manifest.json` | Liste générée **automatiquement** par GitHub. N'y touche pas. |
| `launcher/` | Le code du launcher (application Electron). |
| `tools/generate-manifest.js` | Le petit script qui fabrique `manifest.json`. |
| `.github/workflows/` | Les automatisations GitHub (mise à jour de la liste, construction du launcher). |

---

## 1. Mise en place (une seule fois, environ 15 minutes)

### a) Créer le dépôt GitHub
1. Va sur <https://github.com/new>.
2. Nom du dépôt : par exemple `modpack-copain`.
3. Choisis **Public**. C'est obligatoire : tes potes doivent pouvoir télécharger les mods et le launcher sans compte GitHub.
4. Ne coche rien d'autre, puis clique sur **Create repository**.

### b) Envoyer ce dossier sur GitHub
Le plus simple est **GitHub Desktop** (<https://desktop.github.com>) :
1. Installe GitHub Desktop et connecte-toi.
2. *File → Clone repository*, puis choisis ton nouveau dépôt et un dossier sur ton PC.
3. Copie **tout le contenu** de ce dossier (y compris le dossier caché `.github`) dans le dossier cloné.
4. Dans GitHub Desktop, écris un résumé (ex. « Premier envoi ») puis clique sur **Commit to main** et **Push origin**.

> L'envoi par le site web (« Add file → Upload files ») marche aussi, mais il limite chaque fichier à 25 Mo
> et le dossier `.github` est parfois oublié. GitHub Desktop évite ces soucis.

### c) Mettre les mods
1. Copie dans `pack/mods/` les mods **côté client** de ton serveur (en général, le contenu du dossier `mods` du serveur).
   - Les mods **uniquement serveur** (anti-lag serveur, outils d'admin…) n'ont pas besoin d'y être.
   - Tu peux ajouter des mods **uniquement client** (minimap, shaders, sons…) : ils iront chez tes potes.
2. Commit + Push dans GitHub Desktop.
3. Sur la page GitHub du dépôt, onglet **Actions** : l'automatisation « Mettre à jour la liste des mods »
   tourne environ 30 secondes. Une coche verte ✅ veut dire que `pack/manifest.json` est à jour.

### d) Construire le launcher
1. Onglet **Actions**, puis **Construire le launcher** dans la liste de gauche.
2. Bouton **Run workflow**, version `1.0.0`, puis **Run workflow**.
3. Attends environ 10 minutes (coche verte ✅).
4. Va dans **Releases** (colonne de droite de la page du dépôt) : tu y trouves
   - `Modpack-Copain-Setup.exe` pour Windows ;
   - `Modpack-Copain.AppImage` pour Linux.

### e) Donner le launcher à tes potes
Ces liens pointent toujours vers la dernière version (remplace `PSEUDO` et `DEPOT`) :

- Windows : `https://github.com/PSEUDO/DEPOT/releases/latest/download/Modpack-Copain-Setup.exe`
- Linux : `https://github.com/PSEUDO/DEPOT/releases/latest/download/Modpack-Copain.AppImage`

**À leur dire :**
- **Windows** : au premier lancement, Windows peut afficher « Windows a protégé votre ordinateur ».
  C'est normal pour une appli non signée : clic sur **Informations complémentaires**, puis **Exécuter quand même**.
- **Linux** : clic droit sur le fichier → Propriétés → cocher « Autoriser l'exécution » (ou `chmod +x Modpack-Copain.AppImage`), puis double-clic.
- Le **premier** lancement télécharge environ 1 Go (Java, Minecraft, NeoForge, mods) et peut prendre quelques minutes. Les suivants sont rapides.

---

## 2. Ajouter ou enlever un mod

1. **Ajouter** : mets le `.jar` dans `pack/mods/`. **Enlever** : supprime-le de `pack/mods/`.
2. Commit + Push (GitHub Desktop), ou directement sur le site : ouvre `pack/mods`, puis *Add file → Upload files* (ou l'icône 🗑️ sur un fichier pour le supprimer).
3. Attends la coche verte dans **Actions** (environ 30 s).
4. Fais la même chose sur le serveur (dossier `mods` du serveur), puis redémarre-le.

Au prochain clic sur **JOUER**, chaque launcher télécharge les nouveaux mods et **supprime ceux qui ne sont plus dans la liste**.
Tes potes ne touchent à rien.

> ⚠️ Un fichier de plus de 100 Mo ne peut pas aller sur GitHub. C'est rare pour un mod.

## 3. Changer la version de NeoForge, l'adresse du serveur ou le message d'accueil

Modifie `pack/pack.json` (sur le site GitHub : ouvre le fichier, puis l'icône ✏️) :

```json
{
  "name": "Modpack Copain",
  "minecraft": "1.21.1",
  "neoforge": "21.1.268",
  "server": { "host": "game-eu-01.berryheberg.com", "port": 25835 },
  "news": "Le message affiché dans le launcher.",
  "strict": ["mods"]
}
```

Enregistre (*Commit changes*). Le launcher prend en compte le changement au prochain lancement, **sans réinstaller le launcher**.
Pense à mettre la même version de NeoForge sur le serveur.

## 4. Imposer des fichiers de config

Tout fichier placé dans `pack/config/` (par exemple `pack/config/monmod-client.toml`) est copié dans le dossier `config/` de tes potes
et **remis à l'identique à chaque lancement**. Ne mets que ce que tu veux vraiment imposer.
Les réglages perso (touches, graphismes : `options.txt`) ne sont jamais touchés.

Ça marche aussi pour d'autres dossiers : `pack/resourcepacks/`, `pack/shaderpacks/`, `pack/kubejs/`, etc.
Seul `mods/` est « strict » (les fichiers en trop y sont supprimés). Pour rendre un autre dossier strict, ajoute-le dans `"strict"`.

## 5. Réglages disponibles pour tes potes (⚙️)

- **Mémoire** : un curseur (6 à 8 Go conseillés pour un gros modpack).
- **Arguments Java** (avancé) : des options Java en plus, par exemple `-XX:+UseZGC -XX:+ZGenerational`.
  Un `-Xmx` écrit ici remplace la valeur du curseur. En cas de souci, vider le champ remet tout par défaut.
- **Temps de jeu** : affiché sur la page d'accueil, compté par compte Minecraft sur ce PC
  (fichier `temps-de-jeu.json` dans le dossier du jeu). On peut le masquer dans les réglages.

## 6. Modifier le launcher lui-même

L'apparence est dans `launcher/src/ui/` (`index.html`, `style.css`) et l'icône dans `launcher/build/icon.png` (PNG carré, idéalement 512×512).
Après une modification, relance **Actions → Construire le launcher** avec un numéro **plus grand** (`1.0.1`, `1.0.2`…).
Les launchers déjà installés **se mettent à jour tout seuls** : un bouton « Redémarrer et mettre à jour » apparaît.

Pour tester sur ton PC (il faut [Node.js](https://nodejs.org) 22) :

```bash
cd launcher
npm install
npm start
```

En local, le launcher lit l'adresse de la liste dans `launcher/config.json`. Mets-y la tienne :
`https://raw.githubusercontent.com/PSEUDO/DEPOT/main/pack/manifest.json`

---

## Dépannage

| Problème | Solution |
|---|---|
| L'automatisation échoue avec « permission denied » | Dépôt → *Settings → Actions → General → Workflow permissions* : choisis **Read and write permissions**. |
| « Liste des mods inaccessible » | Vérifie que le dépôt est **public** et que l'action « Mettre à jour la liste des mods » a bien fini (coche verte). |
| Le jeu se ferme tout de suite | ⚙️ Réglages → augmente la mémoire (6 à 8 Go pour un gros modpack). Sinon, un mod est peut-être incompatible : regarde les journaux. |
| Fichiers abîmés, installation bloquée | ⚙️ Réglages → **Réparer l'installation**, puis JOUER. |
| « Ce compte ne possède pas Minecraft Java Edition » | Le compte Microsoft utilisé n'a pas acheté Minecraft Java (ou le Game Pass PC). |
| Besoin des journaux | ⚙️ Réglages → **Ouvrir les journaux** → `dernier-lancement.log`. |

**Où sont les fichiers du jeu chez tes potes ?**
- Windows : `%APPDATA%\.modpack-copain\` (le jeu lui-même est dans `instance\` : mondes, captures, options).
- Linux : `~/.modpack-copain/`.

---

## Comment ça marche (pour les curieux)

1. Quand tu modifies `pack/`, GitHub lance `tools/generate-manifest.js`. Il calcule l'empreinte (SHA-1) de chaque fichier
   et écrit `pack/manifest.json`.
2. Au clic sur JOUER, le launcher :
   - télécharge `manifest.json` ;
   - renouvelle la connexion Microsoft ;
   - installe Minecraft 1.21.1 et Java 21 depuis les serveurs officiels de Mojang ;
   - installe NeoForge avec son installeur officiel ;
   - synchronise les mods (télécharge ce qui manque ou a changé, supprime ce qui est en trop) ;
   - ajoute le serveur à la liste multijoueur et lance le jeu **directement connecté** au serveur.
3. La connexion Microsoft passe par la fenêtre officielle de Microsoft. Le launcher ne voit jamais le mot de passe.
   Seul un jeton de session est gardé, chiffré par le système quand c'est possible.

Bibliothèques utilisées : [Electron](https://www.electronjs.org), [msmc](https://github.com/Hanro50/MSMC) (connexion Microsoft),
[electron-builder](https://www.electron.build) / electron-updater, adm-zip. Toutes sous licence MIT.
