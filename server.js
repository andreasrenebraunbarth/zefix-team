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
const FILE_DIR = path.join(DATA_DIR, 'files'); // Dateien-Seite: NICHT öffentlich, nur über /api/files/…/download
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 8 * 1024 * 1024; // 8 MB (Bilder als Base64)
const SESSION_TTL = 8 * 60 * 60 * 1000; // 8 Stunden

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(FILE_DIR, { recursive: true });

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
db.videos ||= [];
db.chat ||= [];
db.groups ||= [];
db.images ||= [];
db.mails ||= [];
db.music ||= [];
db.mentors ||= [];
db.files ||= [];
for (const m of db.chat) m.room ||= 'team'; // alte Nachrichten gehören zum Team-Chat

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
const publicFile = f => ({ id: f.id, title: f.title, text: f.text, name: f.name, ext: f.ext, size: f.size, visibility: f.visibility, added: f.added });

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
  if (name && /^[a-f0-9]{24}\.(png|jpg|gif|webp|mp4|webm|ogv|mov|mp3|wav)$/.test(name)) fs.rm(path.join(UPLOAD_DIR, name), () => {});
}

// ---------- Videos ----------
const MAX_VIDEO = 200 * 1024 * 1024; // 200 MB
const VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/ogg': 'ogv', 'video/quicktime': 'mov' };
function youtubeId(link) {
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(String(link || ''));
  return m ? m[1] : null;
}
// Video-Datei direkt auf die Platte streamen (nicht im Speicher halten)
function saveVideoStream(req, type) {
  const ext = VIDEO_TYPES[type];
  if (!ext) return Promise.reject(new Error('Video muss MP4, WEBM, OGG oder MOV sein'));
  return saveMediaStream(req, ext, MAX_VIDEO, 'Video ist größer als 200 MB');
}
// Datei direkt auf die Platte streamen (nicht im Speicher halten)
function saveMediaStream(req, ext, max, tooBig, dir = UPLOAD_DIR) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] || 0) > max) return reject(new Error(tooBig));
    const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
    const file = path.join(dir, name);
    const out = fs.createWriteStream(file);
    let size = 0, failed = false;
    const fail = msg => { if (failed) return; failed = true; out.destroy(); fs.rm(file, () => {}); req.destroy(); reject(new Error(msg)); };
    req.on('data', c => { size += c.length; if (size > max) fail(tooBig); });
    req.on('error', () => fail('Upload abgebrochen'));
    req.on('aborted', () => fail('Upload abgebrochen'));
    out.on('error', () => fail('Speichern fehlgeschlagen'));
    out.on('finish', () => { if (!failed) size ? resolve(name) : fail('Leere Datei'); });
    req.pipe(out);
  });
}

// ---------- Musik (nur MP3 und WAV) ----------
const MAX_AUDIO = 100 * 1024 * 1024; // 100 MB (WAV-Dateien sind groß)
const AUDIO_TYPES = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/vnd.wave': 'wav' };
// Am Dateianfang prüfen, ob es wirklich MP3 bzw. WAV ist (nicht nur die Endung)
function checkAudio(name) {
  const fd = fs.openSync(path.join(UPLOAD_DIR, name), 'r');
  const b = Buffer.alloc(12);
  fs.readSync(fd, b, 0, 12, 0); fs.closeSync(fd);
  if (name.endsWith('.mp3')) return b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
  return b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE';
}

// ---------- Dateien (Admin und Team laden hoch, ändern, löschen) ----------
const MAX_FILE = 100 * 1024 * 1024; // 100 MB
// Erlaubte Endungen (keine Programme wie .exe/.bat/.sh, keine Webseiten wie .html)
const FILE_EXT = new Set([
  'pdf', 'txt', 'csv', 'md', 'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', // Dokumente
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg',                                                     // Bilder
  'mp3', 'wav', 'mp4', 'mov', 'webm',                                                             // Ton & Video
  'zip',                                                                                          // Archive
  'stl', 'obj', '3mf', 'gcode', 'dxf',                                                            // 3D-Druck & Laser
  'sb3', 'ino', 'py', 'hex',                                                                      // Scratch, Arduino, Python, micro:bit
]);
const VISIBILITY = ['all', 'login', 'staff'];   // alle · nur Eingeloggte · nur Admin & Team
const canSeeFile = (f, user) => f.visibility === 'all' || (f.visibility === 'login' && !!user) || (f.visibility === 'staff' && isStaff(user));
// Dateiname zum Anzeigen/Herunterladen: keine Pfade, keine Steuerzeichen
const cleanFileName = n => String(n || '').replace(/[\\/]/g, '_').replace(/[\x00-\x1f\x7f"<>:|?*]/g, '').trim().slice(-120);
function deleteStoredFile(name) {
  if (name && /^[a-f0-9]{24}\.[a-z0-9]{1,5}$/.test(name)) fs.rm(path.join(FILE_DIR, name), () => {});
}
function sendDownload(res, f) {
  const file = path.join(FILE_DIR, f.file);
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'Datei nicht gefunden' });
    const ascii = f.name.replace(/[^\w.\- ]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',   // immer herunterladen, nie im Browser ausführen
      'Content-Length': st.size,
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'Cache-Control': f.visibility === 'all' ? 'public, max-age=300' : 'private, no-store',
    });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- Wetter (Open-Meteo, kostenlos, ohne Schlüssel) ----------
// Ort über Umgebungsvariablen änderbar, Standard: München
const WEATHER = {
  name: process.env.WEATHER_NAME || 'München',
  lat: Number(process.env.WEATHER_LAT || 48.137),
  lon: Number(process.env.WEATHER_LON || 11.575),
  api: process.env.WEATHER_API || 'https://api.open-meteo.com',
};
const WEATHER_TTL = 15 * 60 * 1000; // höchstens alle 15 Minuten neu abfragen
let weatherCache = null;            // { time, data }
let weatherPending = null;
async function getWeather() {
  if (weatherCache && Date.now() - weatherCache.time < WEATHER_TTL) return weatherCache.data;
  if (weatherPending) return weatherPending;
  const q = new URLSearchParams({
    latitude: WEATHER.lat, longitude: WEATHER.lon, timezone: 'Europe/Berlin', forecast_days: '5',
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day,relative_humidity_2m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  weatherPending = (async () => {
    try {
      const r = await fetch(`${WEATHER.api}/v1/forecast?${q}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('Wetterdienst antwortet nicht');
      const j = await r.json();
      const c = j.current, d = j.daily;
      const data = {
        place: WEATHER.name, updated: new Date().toISOString(),
        current: { temp: c.temperature_2m, feels: c.apparent_temperature, code: c.weather_code, wind: c.wind_speed_10m, day: !!c.is_day, humidity: c.relative_humidity_2m },
        days: d.time.map((t, i) => ({ date: t, code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_probability_max[i] })),
      };
      weatherCache = { time: Date.now(), data };
      return data;
    } catch (e) {
      if (weatherCache) return weatherCache.data; // lieber alte Daten als gar keine
      throw new Error('Wetter gerade nicht verfügbar');
    } finally { weatherPending = null; }
  })();
  return weatherPending;
}

// ---------- Chat ----------
const MAX_CHAT = 500;           // so viele Nachrichten pro Chat/Gruppe werden aufgehoben
const ROLES = ['admin', 'team', 'kind'];
const isStaff = u => !!u && (u.role === 'admin' || u.role === 'team');
const memberInfo = id => { const u = db.users.find(x => x.userid === id); return u ? { userid: u.userid, name: u.name, role: u.role } : null; };
// Wer darf in welchem Chat lesen / schreiben?
//   'team'     = Team-Chat: nur Admin und Team
//   Gruppen-ID = Gruppe: Admin immer; Team und Kinder nur, wenn eingeladen.
//                Schreiben dürfen nur Admin und Team, Kinder lesen nur.
function roomAccess(user, room) {
  if (!user) return null;
  if (room === 'team') return isStaff(user) ? { read: true, write: true, group: null } : null;
  const g = db.groups.find(x => x.id === room);
  if (!g) return null;
  const member = g.members.includes(user.userid);
  if (user.role !== 'admin' && !member) return null;
  return { read: true, write: isStaff(user), group: g };
}
const lastMsg = new Map();      // userid -> Zeitpunkt der letzten Nachricht (gegen Spam)

// ---------- API ----------
async function api(req, res, url) {
  const user = getUser(req);
  const p = url.pathname;
  const method = req.method;
  const canEdit = user && (user.role === 'admin' || user.role === 'team');
  const isAdmin = user && user.role === 'admin';

  const ctype = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();

  // Video-Datei hochladen – nur Admin und Team (Titel und Datum in der Adresse)
  if (p === '/api/videos/upload' && method === 'POST') {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const title = clean(url.searchParams.get('title'), 120), date = clean(url.searchParams.get('date'), 10);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    if (!validDate(date)) return send(res, 400, { error: 'Datum ungültig' });
    const file = await saveVideoStream(req, ctype);
    const video = { id: crypto.randomUUID(), title, date, file, youtube: null, author: user.userid, updated: new Date().toISOString() };
    db.videos.push(video); saveDb(db);
    return send(res, 201, { video });
  }

  // Musik-Datei hochladen – nur Admin und Team, nur MP3 und WAV
  if (p === '/api/music/upload' && method === 'POST') {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const title = clean(url.searchParams.get('title'), 120), artist = clean(url.searchParams.get('artist'), 120);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    const ext = AUDIO_TYPES[ctype];
    if (!ext) return send(res, 400, { error: 'Nur MP3- und WAV-Dateien sind erlaubt' });
    const file = await saveMediaStream(req, ext, MAX_AUDIO, 'Musik-Datei ist größer als 100 MB');
    if (!checkAudio(file)) { deleteImage(file); return send(res, 400, { error: `Das ist keine echte ${ext.toUpperCase()}-Datei` }); }
    const track = { id: crypto.randomUUID(), title, artist, file, format: ext, author: user.userid, added: new Date().toISOString() };
    db.music.push(track); saveDb(db);
    return send(res, 201, { track });
  }

  // Datei hochladen – nur Admin und Team (Infos in der Adresse, Datei als Rohdaten)
  // Content-Type muss application/octet-stream sein: das kann ein fremdes Formular nicht senden (CSRF-Schutz)
  if (p === '/api/files/upload' && method === 'POST') {
    if (!canEdit) return send(res, 403, { error: 'Nur Admin und Team können Dateien hochladen' });
    if (ctype !== 'application/octet-stream') return send(res, 415, { error: 'Falscher Upload-Typ' });
    const name = cleanFileName(url.searchParams.get('name'));
    const ext = (/\.([a-z0-9]{1,5})$/i.exec(name) || [])[1]?.toLowerCase();
    if (!name || !ext || !FILE_EXT.has(ext)) return send(res, 400, { error: 'Dieser Dateityp ist nicht erlaubt' });
    const visibility = url.searchParams.get('visibility') || 'all';
    if (!VISIBILITY.includes(visibility)) return send(res, 400, { error: 'Sichtbarkeit ungültig' });
    const title = clean(url.searchParams.get('title'), 120) || name.replace(/\.[^.]+$/, '');
    const file = await saveMediaStream(req, ext, MAX_FILE, 'Datei ist größer als 100 MB', FILE_DIR);
    const size = fs.statSync(path.join(FILE_DIR, file)).size;
    const entry = { id: crypto.randomUUID(), title, text: clean(url.searchParams.get('text'), 500), name, ext, size, file, visibility, author: user.userid, added: new Date().toISOString() };
    db.files.push(entry); saveDb(db);
    return send(res, 201, { file: publicFile(entry) });
  }

  // Schutz gegen fremde Seiten (CSRF): schreibende Anfragen nur als JSON
  if (method !== 'GET' && ctype !== 'application/json')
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

  // Neuigkeiten schreiben – nur Admin
  if (p === '/api/posts' && method === 'POST') {
    if (!isAdmin) return send(res, 403, { error: 'Nur Admins können Neuigkeiten schreiben' });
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
    if (!isAdmin) return send(res, 403, { error: 'Nur Admins können Neuigkeiten ändern' });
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

  // Bilder (Galerie) – ansehen dürfen alle, hochladen/ändern nur Admin und Team
  if (p === '/api/images' && method === 'GET') {
    const images = [...db.images].sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated));
    return send(res, 200, { images });
  }
  if (p === '/api/images' && method === 'POST') {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const b = await readBody(req);
    const title = clean(b.title, 120), date = clean(b.date, 10);
    if (!validDate(date)) return send(res, 400, { error: 'Datum ungültig' });
    if (!b.image) return send(res, 400, { error: 'Bild fehlt' });
    const img = { id: crypto.randomUUID(), title, date, file: saveImage(b.image), author: user.userid, updated: new Date().toISOString() };
    db.images.push(img); saveDb(db);
    return send(res, 201, { image: img });
  }
  m = /^\/api\/images\/([a-f0-9-]{36})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const img = db.images.find(x => x.id === m[1]);
    if (!img) return send(res, 404, { error: 'Bild nicht gefunden' });
    if (method === 'DELETE') {
      deleteImage(img.file);
      db.images = db.images.filter(x => x !== img); saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    const date = clean(b.date, 10);
    if (!validDate(date)) return send(res, 400, { error: 'Datum ungültig' });
    Object.assign(img, { title: clean(b.title, 120), date, author: user.userid, updated: new Date().toISOString() });
    saveDb(db);
    return send(res, 200, { image: img });
  }

  // Wetter – für alle
  if (p === '/api/weather' && method === 'GET') {
    try { return send(res, 200, await getWeather()); }
    catch (e) { return send(res, 503, { error: e.message }); }
  }

  // Mentor*innen – ansehen dürfen alle; eintragen/ändern nur Admin und Team (Kinder: keine Rechte)
  if (p === '/api/mentors' && method === 'GET') {
    return send(res, 200, { mentors: [...db.mentors].sort((a, b) => a.name.localeCompare(b.name, 'de')) });
  }
  if (p === '/api/mentors' && method === 'POST') {
    if (!canEdit) return send(res, 403, { error: 'Nur Admin und Team können Mentor*innen eintragen' });
    const b = await readBody(req);
    const name = clean(b.name, 80);
    if (!name) return send(res, 400, { error: 'Name fehlt' });
    const mentor = {
      id: crypto.randomUUID(), name, topic: clean(b.topic, 120), text: clean(b.text, 1500),
      image: b.image ? saveImage(b.image) : null, author: user.userid, updated: new Date().toISOString(),
    };
    db.mentors.push(mentor); saveDb(db);
    return send(res, 201, { mentor });
  }
  m = /^\/api\/mentors\/([a-f0-9-]{36})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!canEdit) return send(res, 403, { error: 'Nur Admin und Team können Mentor*innen ändern' });
    const mentor = db.mentors.find(x => x.id === m[1]);
    if (!mentor) return send(res, 404, { error: 'Mentor*in nicht gefunden' });
    if (method === 'DELETE') {
      deleteImage(mentor.image);
      db.mentors = db.mentors.filter(x => x !== mentor); saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    const name = clean(b.name, 80);
    if (!name) return send(res, 400, { error: 'Name fehlt' });
    if (b.image) { const n = saveImage(b.image); deleteImage(mentor.image); mentor.image = n; }
    else if (b.removeImage) { deleteImage(mentor.image); mentor.image = null; }
    Object.assign(mentor, { name, topic: clean(b.topic, 120), text: clean(b.text, 1500), author: user.userid, updated: new Date().toISOString() });
    saveDb(db);
    return send(res, 200, { mentor });
  }

  // Dateien – jede*r sieht nur, was für sie/ihn freigegeben ist
  if (p === '/api/files' && method === 'GET') {
    const files = db.files.filter(f => canSeeFile(f, user)).sort((a, b) => b.added.localeCompare(a.added)).map(publicFile);
    return send(res, 200, { files });
  }
  m = /^\/api\/files\/([a-f0-9-]{36})\/download$/.exec(p);
  if (m && method === 'GET') {
    const f = db.files.find(x => x.id === m[1]);
    if (!f || !canSeeFile(f, user)) return send(res, 404, { error: 'Datei nicht gefunden' }); // nicht verraten, dass es sie gibt
    return sendDownload(res, f);
  }
  m = /^\/api\/files\/([a-f0-9-]{36})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!canEdit) return send(res, 403, { error: 'Nur Admin und Team können Dateien ändern' });
    const f = db.files.find(x => x.id === m[1]);
    if (!f) return send(res, 404, { error: 'Datei nicht gefunden' });
    if (method === 'DELETE') {
      deleteStoredFile(f.file);
      db.files = db.files.filter(x => x !== f); saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    const title = clean(b.title, 120);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    if (!VISIBILITY.includes(b.visibility)) return send(res, 400, { error: 'Sichtbarkeit ungültig' });
    Object.assign(f, { title, text: clean(b.text, 500), visibility: b.visibility });
    saveDb(db);
    return send(res, 200, { file: publicFile(f) });
  }

  // Musik – anhören dürfen alle (auch Kinder ohne Login)
  if (p === '/api/music' && method === 'GET') {
    return send(res, 200, { tracks: [...db.music].reverse() });
  }
  m = /^\/api\/music\/([a-f0-9-]{36})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const t = db.music.find(x => x.id === m[1]);
    if (!t) return send(res, 404, { error: 'Lied nicht gefunden' });
    if (method === 'DELETE') {
      deleteImage(t.file);
      db.music = db.music.filter(x => x !== t); saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    const title = clean(b.title, 120);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    Object.assign(t, { title, artist: clean(b.artist, 120) });
    saveDb(db);
    return send(res, 200, { track: t });
  }

  // ---------- Interne Post ----------
  // Admin und Team schreiben an alle; Kinder empfangen und lesen nur.
  const mailView = x => ({
    ...x, readBy: undefined, deletedBy: undefined,
    fromInfo: memberInfo(x.from) || { userid: x.from, name: x.fromName, role: '' },
    toInfo: x.to.map(id => memberInfo(id) || { userid: id, name: id, role: '' }),
    unread: x.to.includes(user.userid) && !x.readBy.includes(user.userid),
  });
  if (p === '/api/mail' && method === 'GET') {
    if (!user) return send(res, 401, { error: 'Bitte einloggen' });
    const box = url.searchParams.get('box') === 'sent' ? 'sent' : 'inbox';
    const list = db.mails.filter(x => !x.deletedBy.includes(user.userid) &&
      (box === 'sent' ? x.from === user.userid : x.to.includes(user.userid)));
    const unread = db.mails.filter(x => x.to.includes(user.userid) && !x.readBy.includes(user.userid) && !x.deletedBy.includes(user.userid)).length;
    return send(res, 200, { mails: list.slice().reverse().map(mailView), unread });
  }
  if (p === '/api/mail' && method === 'POST') {
    if (!isStaff(user)) return send(res, 403, { error: 'Nur Admin und Team können Nachrichten schreiben' });
    const b = await readBody(req);
    const to = [...new Set(Array.isArray(b.to) ? b.to.map(x => clean(x, 30)) : [])].filter(id => db.users.some(u => u.userid === id));
    const subject = clean(b.subject, 150), text = clean(b.text, 5000);
    if (!to.length) return send(res, 400, { error: 'Bitte mindestens einen Empfänger auswählen' });
    if (to.length > 100) return send(res, 400, { error: 'Höchstens 100 Empfänger' });
    if (!subject) return send(res, 400, { error: 'Betreff fehlt' });
    if (!text) return send(res, 400, { error: 'Nachricht ist leer' });
    if (Date.now() - (lastMsg.get(user.userid) || 0) < 1000) return send(res, 429, { error: 'Nicht so schnell 🙂' });
    lastMsg.set(user.userid, Date.now());
    const mail = { id: crypto.randomUUID(), from: user.userid, fromName: user.name, to, subject, text, time: new Date().toISOString(), readBy: [], deletedBy: [] };
    db.mails.push(mail); saveDb(db);
    return send(res, 201, { mail: mailView(mail) });
  }
  m = /^\/api\/mail\/([a-f0-9-]{36})(\/read)?$/.exec(p);
  if (m && ((method === 'POST' && m[2]) || (method === 'DELETE' && !m[2]))) {
    if (!user) return send(res, 401, { error: 'Bitte einloggen' });
    const mail = db.mails.find(x => x.id === m[1]);
    if (!mail || (mail.from !== user.userid && !mail.to.includes(user.userid))) return send(res, 404, { error: 'Nachricht nicht gefunden' });
    if (method === 'POST') {
      if (mail.to.includes(user.userid) && !mail.readBy.includes(user.userid)) { mail.readBy.push(user.userid); saveDb(db); }
      return send(res, 200, { ok: true });
    }
    if (!mail.deletedBy.includes(user.userid)) mail.deletedBy.push(user.userid);
    // Wenn alle Beteiligten sie gelöscht haben, ganz entfernen
    const everyone = new Set([mail.from, ...mail.to]);
    if ([...everyone].every(id => mail.deletedBy.includes(id) || !db.users.some(u => u.userid === id)))
      db.mails = db.mails.filter(x => x !== mail);
    saveDb(db);
    return send(res, 200, { ok: true });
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

  // Videos – ansehen dürfen alle (auch Kinder ohne Login)
  if (p === '/api/videos' && method === 'GET') {
    const videos = [...db.videos].sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated));
    return send(res, 200, { videos });
  }
  // YouTube-Link hinzufügen – nur Admin und Team
  if (p === '/api/videos' && method === 'POST') {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const b = await readBody(req);
    const title = clean(b.title, 120), date = clean(b.date, 10), yt = youtubeId(b.youtube);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    if (!validDate(date)) return send(res, 400, { error: 'Datum ungültig' });
    if (!yt) return send(res, 400, { error: 'Kein gültiger YouTube-Link' });
    const video = { id: crypto.randomUUID(), title, date, file: null, youtube: yt, author: user.userid, updated: new Date().toISOString() };
    db.videos.push(video); saveDb(db);
    return send(res, 201, { video });
  }
  m = /^\/api\/videos\/([a-f0-9-]{36})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!canEdit) return send(res, 403, { error: 'Keine Berechtigung' });
    const video = db.videos.find(x => x.id === m[1]);
    if (!video) return send(res, 404, { error: 'Video nicht gefunden' });
    if (method === 'DELETE') {
      deleteImage(video.file);
      db.videos = db.videos.filter(x => x !== video); saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    const title = clean(b.title, 120), date = clean(b.date, 10);
    if (!title) return send(res, 400, { error: 'Titel fehlt' });
    if (!validDate(date)) return send(res, 400, { error: 'Datum ungültig' });
    Object.assign(video, { title, date, author: user.userid, updated: new Date().toISOString() });
    saveDb(db);
    return send(res, 200, { video });
  }

  // Chats & Gruppen, die ich sehen darf
  if (p === '/api/rooms' && method === 'GET') {
    if (!user) return send(res, 401, { error: 'Bitte einloggen' });
    const rooms = [];
    if (isStaff(user)) rooms.push({ id: 'team', name: 'Team-Chat', type: 'team', write: true });
    for (const g of db.groups) {
      const a = roomAccess(user, g.id);
      if (!a) continue;
      rooms.push({
        id: g.id, name: g.name, type: 'group', write: a.write,
        // Mitgliederliste nur für Admin und Team
        members: isStaff(user) ? g.members.map(memberInfo).filter(Boolean) : undefined,
        count: g.members.length,
      });
    }
    return send(res, 200, { rooms });
  }

  // Gruppen anlegen / umbenennen / löschen – nur Admin
  if (p === '/api/groups' && method === 'POST') {
    if (!isAdmin) return send(res, 403, { error: 'Nur Admins können Gruppen anlegen' });
    const name = clean((await readBody(req)).name, 60);
    if (!name) return send(res, 400, { error: 'Gruppenname fehlt' });
    const g = { id: crypto.randomUUID(), name, members: [user.userid], created: new Date().toISOString(), createdBy: user.userid };
    db.groups.push(g); saveDb(db);
    return send(res, 201, { group: g });
  }
  m = /^\/api\/groups\/([a-f0-9-]{36})$/.exec(p);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    if (!isAdmin) return send(res, 403, { error: 'Nur Admins können Gruppen ändern' });
    const g = db.groups.find(x => x.id === m[1]);
    if (!g) return send(res, 404, { error: 'Gruppe nicht gefunden' });
    if (method === 'DELETE') {
      db.groups = db.groups.filter(x => x !== g);
      db.chat = db.chat.filter(x => x.room !== g.id);
      saveDb(db);
      return send(res, 200, { ok: true });
    }
    const name = clean((await readBody(req)).name, 60);
    if (!name) return send(res, 400, { error: 'Gruppenname fehlt' });
    g.name = name; saveDb(db);
    return send(res, 200, { group: g });
  }

  // In Gruppe einladen / aus Gruppe entfernen – Admin und Team (Team nur in eigenen Gruppen)
  m = /^\/api\/groups\/([a-f0-9-]{36})\/members(?:\/([a-zA-Z0-9._-]{2,30}))?$/.exec(p);
  if (m && (method === 'POST' || method === 'DELETE')) {
    const a = roomAccess(user, m[1]);
    if (!a || !a.write) return send(res, 403, { error: 'Nur Admin und Team können einladen' });
    const g = a.group;
    if (method === 'POST') {
      const id = clean((await readBody(req)).userid, 30);
      const u = db.users.find(x => x.userid === id);
      if (!u) return send(res, 404, { error: 'Benutzer nicht gefunden' });
      if (!g.members.includes(u.userid)) { g.members.push(u.userid); saveDb(db); }
      return send(res, 200, { members: g.members.map(memberInfo).filter(Boolean) });
    }
    const id = m[2];
    const u = db.users.find(x => x.userid === id);
    if (!isAdmin && u && u.role !== 'kind' && u.userid !== user.userid)
      return send(res, 403, { error: 'Team kann nur Kinder entfernen' });
    g.members = g.members.filter(x => x !== id); saveDb(db);
    return send(res, 200, { members: g.members.map(memberInfo).filter(Boolean) });
  }

  // Alle Personen (zum Einladen) – Admin und Team
  if (p === '/api/members' && method === 'GET') {
    if (!isStaff(user)) return send(res, 403, { error: 'Keine Berechtigung' });
    return send(res, 200, { users: db.users.map(u => memberInfo(u.userid)) });
  }

  // Nachrichten lesen / schreiben
  if (p === '/api/chat') {
    if (!user) return send(res, 401, { error: 'Bitte einloggen' });
    if (method === 'GET') {
      const room = url.searchParams.get('room') || 'team';
      if (!roomAccess(user, room)) return send(res, 403, { error: 'Kein Zugang zu diesem Chat' });
      const all = db.chat.filter(x => x.room === room);
      const after = url.searchParams.get('after');
      const i = after ? all.findIndex(x => x.id === after) : -1;
      const messages = i >= 0 ? all.slice(i + 1) : all.slice(-100);
      return send(res, 200, { messages, ids: all.map(x => x.id) });
    }
    if (method === 'POST') {
      const b = await readBody(req);
      const room = clean(b.room, 36) || 'team';
      const a = roomAccess(user, room);
      if (!a) return send(res, 403, { error: 'Kein Zugang zu diesem Chat' });
      if (!a.write) return send(res, 403, { error: 'Hier können nur Admin und Team schreiben' });
      const text = clean(b.text, 1000);
      if (!text) return send(res, 400, { error: 'Nachricht ist leer' });
      if (Date.now() - (lastMsg.get(user.userid) || 0) < 1000) return send(res, 429, { error: 'Nicht so schnell 🙂' });
      lastMsg.set(user.userid, Date.now());
      const msg = { id: crypto.randomUUID(), room, userid: user.userid, name: user.name, role: user.role, text, time: new Date().toISOString() };
      db.chat.push(msg);
      const inRoom = db.chat.filter(x => x.room === room);
      if (inRoom.length > MAX_CHAT) { const drop = new Set(inRoom.slice(0, inRoom.length - MAX_CHAT)); db.chat = db.chat.filter(x => !drop.has(x)); }
      saveDb(db);
      return send(res, 201, { message: msg });
    }
  }
  m = /^\/api\/chat\/([a-f0-9-]{36})$/.exec(p);
  if (m && method === 'DELETE') {
    const msg = db.chat.find(x => x.id === m[1]);
    if (!msg) return send(res, 404, { error: 'Nachricht nicht gefunden' });
    const a = roomAccess(user, msg.room);
    if (!a || !a.write) return send(res, 403, { error: 'Keine Berechtigung' });
    if (!isAdmin && msg.userid !== user.userid) return send(res, 403, { error: 'Nur eigene Nachrichten löschen' });
    db.chat = db.chat.filter(x => x !== msg); saveDb(db);
    return send(res, 200, { ok: true });
  }

  // Benutzerverwaltung – Admin; Team darf nur Kinder-Logins anlegen
  if (p === '/api/users') {
    if (method === 'POST' && isStaff(user)) {
      const b = await readBody(req);
      const userid = clean(b.userid, 30), pin = clean(b.pin, 8), role = b.role, name = clean(b.name, 60);
      if (!isAdmin && role !== 'kind') return send(res, 403, { error: 'Team kann nur Kinder anlegen' });
      if (!validUserid(userid)) return send(res, 400, { error: 'User-ID: 2–30 Zeichen (Buchstaben, Zahlen, . _ -)' });
      if (!validPin(pin)) return send(res, 400, { error: 'PIN muss 4–8 Ziffern haben' });
      if (!ROLES.includes(role)) return send(res, 400, { error: 'Rolle muss Admin, Team oder Kind sein' });
      if (db.users.some(x => x.userid.toLowerCase() === userid.toLowerCase()))
        return send(res, 409, { error: 'User-ID gibt es schon' });
      const u = { userid, role, name: name || userid, created: new Date().toISOString(), ...hashPin(pin) };
      db.users.push(u); saveDb(db);
      return send(res, 201, { user: publicUser(u) });
    }
    if (!isAdmin) return send(res, 403, { error: 'Nur für Admins' });
    if (method === 'GET') return send(res, 200, { users: db.users.map(publicUser) });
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
      for (const g of db.groups) g.members = g.members.filter(x => x !== u.userid);
      for (const [t, s] of sessions) if (s.userid === u.userid) sessions.delete(t);
      saveDb(db);
      return send(res, 200, { ok: true });
    }
    const b = await readBody(req);
    if (b.role !== undefined) {
      if (!ROLES.includes(b.role)) return send(res, 400, { error: 'Rolle muss Admin, Team oder Kind sein' });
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
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
};
// Videos in Stücken ausliefern (Range), damit man vor- und zurückspulen kann
function serveVideo(req, res, rel) {
  const file = path.normalize(path.join(UPLOAD_DIR, rel));
  if (!file.startsWith(UPLOAD_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Nicht gefunden'); }
    const type = MIME[path.extname(file).toLowerCase()];
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (!m || (m[1] === '' && m[2] === '')) {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes' });
      return fs.createReadStream(file).pipe(res);
    }
    let start = m[1] === '' ? st.size - Number(m[2]) : Number(m[1]);
    let end = m[1] === '' || m[2] === '' ? st.size - 1 : Math.min(Number(m[2]), st.size - 1);
    if (start < 0) start = 0;
    if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes' });
    fs.createReadStream(file, { start, end }).pipe(res);
  });
}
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
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https://i.ytimg.com; media-src 'self' blob:; frame-src https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'");
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/uploads/')) {
      const rel = url.pathname.slice(9);
      return /\.(mp4|webm|ogv|mov|mp3|wav)$/i.test(rel) ? serveVideo(req, res, rel) : serveFile(res, UPLOAD_DIR, rel);
    }
    return serveFile(res, PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  } catch (e) {
    send(res, 400, { error: e.message || 'Fehler' });
  }
});

server.listen(PORT, () => console.log(`Zefix Team läuft auf http://localhost:${PORT}`));
