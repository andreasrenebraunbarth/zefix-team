// Zefix Team – kleiner Webserver ohne externe Abhängigkeiten (nur Node.js >= 18)
// Rollen:
//   admin – Login mit User-ID + PIN, darf Beiträge UND Benutzer bearbeiten
//   team  – Login mit User-ID + PIN, darf Beiträge bearbeiten
//   kinder – kein Login, nur ansehen (ohne Bearbeiten)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 8 * 1024 * 1024; // 8 MB (Bilder als Base64)
const SESSION_TTL = 8 * 60 * 60 * 1000; // 8 Stunden

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- PIN-Hashing ----------
function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(pin), salt, 64).toString('hex');
  return { salt, hash };
}
function checkPin(pin, user) {
  const { hash } = hashPin(pin, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}

// ---------- Datenbank (JSON-Datei) ----------
function loadDb() {
  if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const pin = process.env.ADMIN_PIN || '1234';
  const db = {
    users: [{ userid: 'admin', role: 'admin', name: 'Administrator', created: new Date().toISOString(), ...hashPin(pin) }],
    posts: [{
      id: crypto.randomUUID(),
      title: 'Willkommen beim Zefix Team!',
      text: 'Hier findet ihr alle Neuigkeiten, Termine und Bilder vom Zefix Team.',
      date: new Date().toISOString().slice(0, 10),
      image: null,
      author: 'admin',
      updated: new Date().toISOString(),
    }],
  };
  saveDb(db);
  console.log(`\n  Erster Start: Admin angelegt -> User-ID "admin", PIN "${pin}"`);
  if (!process.env.ADMIN_PIN) console.log('  BITTE PIN sofort im Admin-Bereich ändern!\n');
  return db;
}
function saveDb(d) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
let db = loadDb();

// ---------- Sessions & Login-Schutz ----------
const sessions = new Map(); // token -> { userid, expires }
const failed = new Map();   // ip -> { count, until }

function getUser(req) {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  if (!m) return null;
  const s = sessions.get(m[1]);
  if (!s || s.expires < Date.now()) { sessions.delete(m[1]); return null; }
  const u = db.users.find(x => x.userid === s.userid);
  return u ? { userid: u.userid, role: u.role, name: u.name, token: m[1] } : null;
}

// ---------- Helfer ----------
function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Zu groß (max. 5 MB pro Bild)')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('Ungültige Daten')); }
    });
    req.on('error', reject);
  });
}
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const validUserid = s => /^[a-zA-Z0-9._-]{2,30}$/.test(s);
const validPin = s => /^\d{4,8}$/.test(s);
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const publicUser = u => ({ userid: u.userid, role: u.role, name: u.name, created: u.created });

const IMG_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
function saveImage(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new Error('Bild muss PNG, JPG, GIF oder WEBP sein');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1024 * 1024) throw new Error('Bild ist größer als 5 MB');
  const name = crypto.randomBytes(12).toString('hex') + '.' + IMG_TYPES[m[1]];
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return name;
}
function deleteImage(name) {
  if (name && /^[a-f0-9]{24}\.(png|jpg|gif|webp)$/.test(name)) fs.rm(path.join(UPLOAD_DIR, name), () => {});
}

// ---------- API ----------
async function api(req, res, url) {
  const user = getUser(req);
  const p = url.pathname;
  const method = req.method;
  const canEdit = user && (user.role === 'admin' || user.role === 'team');
  const isAdmin = user && user.role === 'admin';

  // Schutz gegen fremde Seiten (CSRF): schreibende Anfragen nur als JSON
  if (method !== 'GET' && !(req.headers['content-type'] || '').startsWith('application/json'))
    return send(res, 415, { error: 'JSON erwartet' });

  if (p === '/api/me' && method === 'GET')
    return send(res, 200, { user: user ? { userid: user.userid, role: user.role, name: user.name } : null });

  if (p === '/api/login' && method === 'POST') {
    const ip = req.socket.remoteAddress;
    const f = failed.get(ip);
    if (f && f.until > Date.now())
      return send(res, 429, { error: 'Zu viele Versuche. Bitte in ein paar Minuten nochmal.' });
    const { userid, pin } = await readBody(req);
    const u = db.users.find(x => x.userid.toLowerCase() === clean(userid, 30).toLowerCase());
    if (!u || !checkPin(clean(pin, 8), u)) {
      const expired = f && f.until && f.until <= Date.now(); // Sperre abgelaufen -> neu zählen
      const count = (f && !expired ? f.count : 0) + 1;
      failed.set(ip, { count, until: count >= 5 ? Date.now() + 10 * 60 * 1000 : 0 });
      return send(res, 401, { error: 'User-ID oder PIN falsch' });
    }
    failed.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { userid: u.userid, expires: Date.now() + SESSION_TTL });
    return send(res, 200, { user: { userid: u.userid, role: u.role, name: u.name } }, {
      'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}`,
    });
  }

  if (p === '/api/logout' && method === 'POST') {
    if (user) sessions.delete(user.token);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
  }

  // Beiträge – lesen dürfen alle (auch Kinder ohne Login)
  if (p === '/api/posts' && method === 'GET') {
    const posts = [...db.posts].sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated));
    return send(res, 200, { posts });
  }

  // Beitrag anlegen – nur Admin und Team
  if (p === '/api/posts' && method === 'POST') {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const b = await readBody(req);
    const title = clean(b.title, 120);
    const date = clean(b.date, 10);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    if (!validDate(date)) return send(res, 400, { error: 'Datum ungültig' });
    const post = {
      id: crypto.randomUUID(), title, text: clean(b.text, 5000), date,
      image: b.image ? saveImage(b.image) : null,
      author: user.userid, updated: new Date().toISOString(),
    };
    db.posts.push(post); saveDb(db);
    return send(res, 201, { post });
  }

  let m = /^\/api\/posts\/([a-f0-9-]{36})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const post = db.posts.find(x => x.id === m[1]);
    if (!post) return send(res, 404, { error: 'Beitrag nicht gefunden' });
    if (method === 'DELETE') {
      deleteImage(post.image);
      db.posts = db.posts.filter(x => x !== post); saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    const title = clean(b.title, 120), date = clean(b.date, 10);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    if (!validDate(date)) return send(res, 400, { error: 'Datum ungültig' });
    if (b.image) { const n = saveImage(b.image); deleteImage(post.image); post.image = n; }
    else if (b.removeImage) { deleteImage(post.image); post.image = null; }
    Object.assign(post, { title, text: clean(b.text, 5000), date, author: user.userid, updated: new Date().toISOString() });
    saveDb(db);
    return send(res, 200, { post });
  }

  // Eigene PIN ändern – Admin und Team
  if (p === '/api/me/pin' && method === 'POST') {
    if (!user) return send(res, 401, { error: 'Bitte einloggen' });
    const { oldPin, newPin } = await readBody(req);
    const u = db.users.find(x => x.userid === user.userid);
    if (!checkPin(clean(oldPin, 8), u)) return send(res, 400, { error: 'Alte PIN falsch' });
    if (!validPin(newPin)) return send(res, 400, { error: 'PIN muss 4–8 Ziffern haben' });
    Object.assign(u, hashPin(newPin)); saveDb(db);
    return send(res, 200, { ok: true });
  }

  // Benutzerverwaltung – nur Admin
  if (p === '/api/users') {
    if (!isAdmin) return send(res, 403, { error: 'Nur für Admins' });
    if (method === 'GET') return send(res, 200, { users: db.users.map(publicUser) });
    if (method === 'POST') {
      const b = await readBody(req);
      const userid = clean(b.userid, 30), pin = clean(b.pin, 8), role = b.role, name = clean(b.name, 60);
      if (!validUserid(userid)) return send(res, 400, { error: 'User-ID: 2–30 Zeichen (Buchstaben, Zahlen, . _ -)' });
      if (!validPin(pin)) return send(res, 400, { error: 'PIN muss 4–8 Ziffern haben' });
      if (!['admin', 'team'].includes(role)) return send(res, 400, { error: 'Rolle muss Admin oder Team sein' });
      if (db.users.some(x => x.userid.toLowerCase() === userid.toLowerCase()))
        return send(res, 409, { error: 'User-ID gibt es schon' });
      const u = { userid, role, name: name || userid, created: new Date().toISOString(), ...hashPin(pin) };
      db.users.push(u); saveDb(db);
      return send(res, 201, { user: publicUser(u) });
    }
  }
  m = /^\/api\/users\/([a-zA-Z0-9._-]{2,30})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!isAdmin) return send(res, 403, { error: 'Nur für Admins' });
    const u = db.users.find(x => x.userid === m[1]);
    if (!u) return send(res, 404, { error: 'Benutzer nicht gefunden' });
    const admins = db.users.filter(x => x.role === 'admin').length;
    if (method === 'DELETE') {
      if (u.userid === user.userid) return send(res, 400, { error: 'Du kannst dich nicht selbst löschen' });
      if (u.role === 'admin' && admins <= 1) return send(res, 400, { error: 'Der letzte Admin kann nicht gelöscht werden' });
      db.users = db.users.filter(x => x !== u);
      for (const [t, s] of sessions) if (s.userid === u.userid) sessions.delete(t);
      saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    if (b.role !== undefined) {
      if (!['admin', 'team'].includes(b.role)) return send(res, 400, { error: 'Rolle muss Admin oder Team sein' });
      if (u.role === 'admin' && b.role !== 'admin' && admins <= 1) return send(res, 400, { error: 'Es muss mindestens einen Admin geben' });
      u.role = b.role;
    }
    if (b.name !== undefined) u.name = clean(b.name, 60) || u.userid;
    if (b.pin) {
      if (!validPin(b.pin)) return send(res, 400, { error: 'PIN muss 4–8 Ziffern haben' });
      Object.assign(u, hashPin(b.pin));
    }
    saveDb(db);
    return send(res, 200, { user: publicUser(u) });
  }

  return send(res, 404, { error: 'Nicht gefunden' });
}

// ---------- Statische Dateien ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
function serveFile(res, base, rel) {
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Nicht gefunden'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'");
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/uploads/')) return serveFile(res, UPLOAD_DIR, url.pathname.slice(9));
    return serveFile(res, PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  } catch (e) {
    send(res, 400, { error: e.message || 'Fehler' });
  }
});

server.listen(PORT, () => console.log(`Zefix Team läuft auf http://localhost:${PORT}`));
