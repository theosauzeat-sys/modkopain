// Outils serveur : statut en ligne (ping Minecraft) et ajout du serveur dans la liste multijoueur.
const net = require('net');
const fs = require('fs');
const path = require('path');

// ---------- Ping (Server List Ping) ----------

function varInt(value) {
  const bytes = [];
  do {
    let b = value & 0x7f;
    value >>>= 7;
    if (value !== 0) b |= 0x80;
    bytes.push(b);
  } while (value !== 0);
  return Buffer.from(bytes);
}

function readVarInt(buf, offset) {
  let value = 0;
  let shift = 0;
  let pos = offset;
  while (true) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
    if (shift > 35) throw new Error('VarInt trop long');
  }
  return { value, size: pos - offset };
}

function packet(id, payload) {
  const body = Buffer.concat([varInt(id), payload]);
  return Buffer.concat([varInt(body.length), body]);
}

function pingServer(host, port, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let data = Buffer.alloc(0);
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done({ online: false }));
    socket.on('error', () => done({ online: false }));
    socket.on('connect', () => {
      const hostBuf = Buffer.from(host, 'utf8');
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(port);
      socket.write(packet(0x00, Buffer.concat([varInt(767), varInt(hostBuf.length), hostBuf, portBuf, varInt(1)])));
      socket.write(packet(0x00, Buffer.alloc(0)));
    });
    socket.on('data', (chunk) => {
      data = Buffer.concat([data, chunk]);
      try {
        const len = readVarInt(data, 0);
        if (!len || data.length < len.size + len.value) return;
        let off = len.size;
        const id = readVarInt(data, off);
        off += id.size;
        const strLen = readVarInt(data, off);
        off += strLen.size;
        const json = JSON.parse(data.slice(off, off + strLen.value).toString('utf8'));
        done({ online: true, players: json.players?.online ?? 0, max: json.players?.max ?? 0 });
      } catch {
        done({ online: false });
      }
    });
  });
}

// ---------- servers.dat (NBT non compressé) ----------

function nbtString(str) {
  const b = Buffer.from(str, 'utf8');
  const len = Buffer.alloc(2);
  len.writeUInt16BE(b.length);
  return Buffer.concat([len, b]);
}

function tag(type, name, payload) {
  return Buffer.concat([Buffer.from([type]), nbtString(name), payload]);
}

function buildServersDat(servers) {
  const entries = servers.map((s) =>
    Buffer.concat([tag(8, 'name', nbtString(s.name)), tag(8, 'ip', nbtString(s.ip)), Buffer.from([0])])
  );
  const count = Buffer.alloc(4);
  count.writeInt32BE(entries.length);
  const list = Buffer.concat([Buffer.from([10]), count, ...entries]); // liste de compounds
  return Buffer.concat([tag(10, '', Buffer.concat([tag(9, 'servers', list), Buffer.from([0])]))]);
}

// Crée la liste multijoueur avec le serveur du groupe (seulement si elle n'existe pas encore,
// pour ne pas écraser les serveurs que les joueurs auraient ajoutés eux-mêmes).
function ensureServerInList(gameDir, name, host, port) {
  const file = path.join(gameDir, 'servers.dat');
  if (fs.existsSync(file)) return;
  fs.mkdirSync(gameDir, { recursive: true });
  const ip = port && Number(port) !== 25565 ? `${host}:${port}` : host;
  fs.writeFileSync(file, buildServersDat([{ name, ip }]));
}

module.exports = { pingServer, ensureServerInList, buildServersDat };
