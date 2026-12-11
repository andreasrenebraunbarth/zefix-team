'use strict';
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
let me = null;
let posts = [];
let editingId = null;

const ROLE_LABEL = { admin: 'Admin', team: 'Team', kind: 'Kind' };
const fmtDate = (iso, opts = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('de-DE', opts);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, method = 'GET', body) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Fehler');
  return data;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2500);
}

// ---------- Datum ----------
function showDates() {
  const now = new Date();
  $('#today').textContent = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('#footer-date').textContent = now.toLocaleDateString('de-DE');
  $('#year').textContent = now.getFullYear();
}

// ---------- Rollen / Ansicht ----------
function applyRole() {
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
  $$('.edit-only').forEach(e => e.classList.toggle('hidden', !canEdit));
  $$('.admin-only').forEach(e => e.classList.toggle('hidden', !(me && me.role === 'admin')));
  $$('.login-only').forEach(e => e.classList.toggle('hidden', !me));
  $('#login-btn').classList.toggle('hidden', !!me);
  $('#logout-btn').classList.toggle('hidden', !me);
  const badge = $('#role-badge');
  badge.className = 'badge ' + (me ? me.role : 'kinder');
  badge.innerHTML = me ? `<span class="b-role">${ROLE_LABEL[me.role]}</span><span class="b-name">: ${esc(me.name)}</span>` : 'Kinder-Ansicht';
  badge.title = me ? `${ROLE_LABEL[me.role]}: ${me.name}` : '';
  if (me) {
    $('#me-name').textContent = me.name; $('#me-userid').textContent = me.userid; $('#me-role').textContent = ROLE_LABEL[me.role];
  }
  const active = document.querySelector('.nav-btn.active');
  if (active && active.classList.contains('hidden')) show('news');
  requestAnimationFrame(updateNavScroll);
  renderPosts();
  renderVideos();
  renderMusic();
  renderMentors();
  renderFiles();
}

// Handy-Menü: Verlauf am Rand zeigen, wenn man weiter wischen kann
function updateNavScroll() {
  const nav = $('nav');
  nav.classList.toggle('scrollable', nav.scrollWidth > nav.clientWidth + 2);
  nav.classList.toggle('at-end', nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 4);
}
$('nav').addEventListener('scroll', updateNavScroll, { passive: true });
window.addEventListener('resize', updateNavScroll);

function show(view) {
  document.body.dataset.view = view;
  $$('.view').forEach(v => v.classList.add('hidden'));
  $('#view-' + view).classList.remove('hidden');
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  const act = document.querySelector('.nav-btn.active');
  const nav = $('nav');
  if (act && nav.scrollWidth > nav.clientWidth) {   // Handy: gewählten Punkt in die Mitte des Menüs schieben
    const r = act.getBoundingClientRect(), n = nav.getBoundingClientRect();
    nav.scrollTo({ left: nav.scrollLeft + (r.left - n.left) - (n.width - r.width) / 2, behavior: 'smooth' });
  }
  if (view === 'admin') loadUsers();
  if (view === 'chat') startChat(); else stopChat();
  if (view === 'mail') loadMail();
  if (view !== 'games' && window.stopGames) window.stopGames();
}
$$('[data-view]').forEach(b => b.addEventListener('click', e => {
  e.preventDefault();
  const fromHero = b.closest('.hero');
  show(b.dataset.view);
  if (fromHero) $('main').scrollIntoView({ behavior: 'smooth', block: 'start' });
  else if (window.scrollY > 300) window.scrollTo({ top: 0, behavior: 'smooth' });
}));
document.body.dataset.view = 'news';

// ---------- Beiträge ----------
async function loadPosts() {
  posts = (await api('/api/posts')).posts;
  renderPosts();
}

function renderPosts() {
  const canEdit = me && me.role === 'admin'; // Neuigkeiten: nur Admin
  const box = $('#posts');
  box.innerHTML = posts.length ? '' : '<p class="empty">Noch keine Beiträge.</p>';
  for (const p of posts) {
    const el = document.createElement('article');
    el.className = 'post card';
    el.innerHTML = `
      ${p.image ? `<img class="post-img" src="/uploads/${esc(p.image)}" alt="${esc(p.title)}" loading="lazy">` : ''}
      <div class="post-body">
        <time class="date-chip" datetime="${esc(p.date)}">
          <b>${new Date(p.date + 'T12:00:00').getDate()}</b>
          <span>${fmtDate(p.date, { month: 'short', year: 'numeric' })}</span>
        </time>
        <h3>${esc(p.title)}</h3>
        <p class="text">${esc(p.text).replace(/\n/g, '<br>')}</p>
        ${canEdit ? `<div class="meta">Zuletzt bearbeitet von ${esc(p.author)} am ${fmtDate(p.updated, { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
        <div class="row end">
          <button class="btn small ghost" data-edit="${p.id}">Bearbeiten</button>
          <button class="btn small danger" data-del="${p.id}">Löschen</button>
        </div>` : ''}
      </div>`;
    box.appendChild(el);
  }
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openPost(posts.find(p => p.id === b.dataset.edit)));
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deletePost(b.dataset.del));
  box.querySelectorAll('.post-img').forEach(img => img.onclick = () => openLightbox(img.src, img.alt));

  renderGallery();
}

// ---------- Bilder (Galerie) ----------
let images = [];
let editingImage = null;

async function loadImages() {
  images = (await api('/api/images')).images;
  renderGallery();
}

function renderGallery() {
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
  // Galerie = eigene Bilder + Bilder aus Beiträgen, neueste zuerst
  const items = [
    ...images.map(i => ({ ...i, src: i.file, own: true })),
    ...posts.filter(p => p.image).map(p => ({ id: p.id, title: p.title, date: p.date, updated: p.updated, src: p.image, own: false })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated));
  const gal = $('#gallery');
  gal.innerHTML = items.length ? '' : '<p class="empty">Noch keine Bilder.</p>';
  for (const it of items) {
    const f = document.createElement('figure');
    f.innerHTML = `<img src="/uploads/${esc(it.src)}" alt="${esc(it.title || 'Bild')}" loading="lazy">
      <figcaption>${it.title ? esc(it.title) + '<br>' : ''}<small>${fmtDate(it.date)}${it.own ? '' : ' · aus Neuigkeiten'}</small></figcaption>
      ${canEdit && it.own ? `<div class="fig-actions">
        <button class="btn small ghost" data-iedit="${it.id}">Bearbeiten</button>
        <button class="btn small danger" data-idel="${it.id}">Löschen</button></div>` : ''}`;
    f.querySelector('img').onclick = () => openLightbox('/uploads/' + it.src, `${it.title ? it.title + ' · ' : ''}${fmtDate(it.date)}`);
    gal.appendChild(f);
  }
  gal.querySelectorAll('[data-iedit]').forEach(b => b.onclick = () => openImages(images.find(i => i.id === b.dataset.iedit)));
  gal.querySelectorAll('[data-idel]').forEach(b => b.onclick = async () => {
    if (!confirm('Dieses Bild wirklich löschen?')) return;
    try { await api(`/api/images/${b.dataset.idel}`, 'DELETE', {}); toast('Gelöscht'); loadImages(); }
    catch (err) { toast(err.message); }
  });
}

// Große Handy-Fotos vor dem Hochladen verkleinern (max. 2000 px, JPEG)
async function shrinkImage(file) {
  if (file.type === 'image/gif') return readFile(file); // Animation erhalten
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return readFile(file);
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) return readFile(file);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

function openImages(img) {
  editingImage = img || null;
  const f = $('#images-form');
  f.reset();
  $('#images-dialog-title').textContent = img ? 'Bild bearbeiten' : 'Bilder hochladen';
  $('#images-save').textContent = img ? 'Speichern' : 'Hochladen';
  f.title.value = img ? img.title : '';
  f.date.value = img ? img.date : new Date().toLocaleDateString('sv-SE');
  $('#images-file-wrap').classList.toggle('hidden', !!img);
  $('#images-preview').innerHTML = img ? `<img src="/uploads/${esc(img.file)}" alt="">` : '';
  $('#images-progress').classList.add('hidden');
  $('#images-error').textContent = '';
  $('#images-save').disabled = false;
  $('#images-dialog').showModal();
}
$('#new-images-btn').onclick = () => openImages(null);

$('#images-form').files.addEventListener('change', e => {
  const box = $('#images-preview');
  box.innerHTML = '';
  for (const file of e.target.files) {
    const i = document.createElement('img');
    i.src = URL.createObjectURL(file); i.alt = '';
    box.appendChild(i);
  }
});

$('#images-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = $('#images-error'), bar = $('#images-progress');
  err.textContent = '';
  const title = f.title.value.trim(), date = f.date.value;
  $('#images-save').disabled = true;
  try {
    if (editingImage) {
      await api(`/api/images/${editingImage.id}`, 'PUT', { title, date });
    } else {
      const files = [...f.files.files];
      if (!files.length) throw new Error('Bitte mindestens ein Bild auswählen');
      bar.classList.remove('hidden'); bar.value = 0;
      let done = 0;
      const failed = [];
      for (const file of files) {
        try { await api('/api/images', 'POST', { title, date, image: await shrinkImage(file) }); }
        catch (e2) { failed.push(`${file.name}: ${e2.message}`); }
        bar.value = Math.round(++done / files.length * 100);
      }
      if (failed.length) { err.textContent = failed.join(' · '); loadImages(); return; }
    }
    $('#images-dialog').close();
    toast(editingImage ? 'Gespeichert ✔' : 'Bilder hochgeladen ✔');
    loadImages();
  } catch (e2) { err.textContent = e2.message; }
  finally { $('#images-save').disabled = false; }
});

function openLightbox(src, caption) {
  const lb = $('#lightbox');
  lb.querySelector('img').src = src;
  lb.querySelector('p').textContent = caption;
  lb.showModal();
}
$('#lightbox').addEventListener('click', () => $('#lightbox').close());

function openPost(p) {
  editingId = p ? p.id : null;
  const f = $('#post-form');
  f.reset();
  $('#post-dialog-title').textContent = p ? 'Beitrag bearbeiten' : 'Neuer Beitrag';
  f.title.value = p ? p.title : '';
  f.text.value = p ? p.text : '';
  f.date.value = p ? p.date : new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, lokales Datum
  const prev = $('#post-preview');
  prev.classList.toggle('hidden', !(p && p.image));
  if (p && p.image) prev.src = '/uploads/' + p.image;
  $('#remove-image-wrap').classList.toggle('hidden', !(p && p.image));
  $('#post-error').textContent = '';
  $('#post-dialog').showModal();
}
$('#new-post-btn').onclick = () => openPost(null);

$('#post-form').image.addEventListener('change', e => {
  const file = e.target.files[0];
  const prev = $('#post-preview');
  if (!file) return;
  prev.src = URL.createObjectURL(file);
  prev.classList.remove('hidden');
});

const readFile = file => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file);
});

$('#post-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const file = f.image.files[0];
  if (file && file.size > 5 * 1024 * 1024) { $('#post-error').textContent = 'Bild ist größer als 5 MB'; return; }
  const body = {
    title: f.title.value, text: f.text.value, date: f.date.value,
    image: file ? await readFile(file) : undefined,
    removeImage: f.removeImage.checked,
  };
  try {
    await api(editingId ? `/api/posts/${editingId}` : '/api/posts', editingId ? 'PUT' : 'POST', body);
    $('#post-dialog').close();
    toast('Gespeichert ✔');
    loadPosts();
  } catch (err) { $('#post-error').textContent = err.message; }
});

async function deletePost(id) {
  if (!confirm('Diesen Beitrag wirklich löschen?')) return;
  try { await api(`/api/posts/${id}`, 'DELETE', {}); toast('Gelöscht'); loadPosts(); }
  catch (err) { toast(err.message); }
}

// ---------- Login ----------
$('#login-btn').onclick = () => { $('#login-form').reset(); $('#login-error').textContent = ''; $('#login-dialog').showModal(); };
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try {
    me = (await api('/api/login', 'POST', { userid: f.userid.value, pin: f.pin.value })).user;
    $('#login-dialog').close();
    toast(`Hallo ${me.name}!`);
    applyRole();
    startMailCheck();
    loadFiles();
  } catch (err) { $('#login-error').textContent = err.message; }
});
$('#logout-btn').onclick = async () => { await api('/api/logout', 'POST', {}); me = null; stopChat(); stopMailCheck(); applyRole(); loadFiles(); toast('Ausgeloggt'); };
$$('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// ---------- PIN ändern ----------
$('#pin-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try { await api('/api/me/pin', 'POST', { oldPin: f.oldPin.value, newPin: f.newPin.value }); f.reset(); toast('PIN geändert ✔'); }
  catch (err) { toast(err.message); }
});

// ---------- Benutzerverwaltung (Admin) ----------
async function loadUsers() {
  try {
    const { users } = await api('/api/users');
    const tb = $('#user-list');
    tb.innerHTML = '';
    for (const u of users) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><code>${esc(u.userid)}</code></td>
        <td>${esc(u.name)}</td>
        <td><select data-role="${esc(u.userid)}">
          <option value="team" ${u.role === 'team' ? 'selected' : ''}>Team</option>
          <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
          <option value="kind" ${u.role === 'kind' ? 'selected' : ''}>Kind</option>
        </select></td>
        <td>${fmtDate(u.created, { day: 'numeric', month: 'numeric', year: 'numeric' })}</td>
        <td class="actions">
          <button class="btn small ghost" data-pin="${esc(u.userid)}">Neue PIN</button>
          ${u.userid !== me.userid ? `<button class="btn small danger" data-deluser="${esc(u.userid)}">Löschen</button>` : ''}
        </td>`;
      tb.appendChild(tr);
    }
    tb.querySelectorAll('[data-role]').forEach(s => s.onchange = async () => {
      try { await api(`/api/users/${s.dataset.role}`, 'PUT', { role: s.value }); toast('Rolle geändert'); }
      catch (err) { toast(err.message); loadUsers(); }
    });
    tb.querySelectorAll('[data-pin]').forEach(b => b.onclick = async () => {
      const pin = prompt(`Neue PIN für ${b.dataset.pin} (4–8 Ziffern):`);
      if (!pin) return;
      try { await api(`/api/users/${b.dataset.pin}`, 'PUT', { pin }); toast('PIN gesetzt ✔'); }
      catch (err) { toast(err.message); }
    });
    tb.querySelectorAll('[data-deluser]').forEach(b => b.onclick = async () => {
      if (!confirm(`Benutzer ${b.dataset.deluser} wirklich löschen?`)) return;
      try { await api(`/api/users/${b.dataset.deluser}`, 'DELETE', {}); toast('Benutzer gelöscht'); loadUsers(); }
      catch (err) { toast(err.message); }
    });
  } catch (err) { toast(err.message); }
}

$('#user-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try {
    await api('/api/users', 'POST', { userid: f.userid.value, name: f.name.value, pin: f.pin.value, role: f.role.value });
    f.reset(); toast('Benutzer hinzugefügt ✔'); loadUsers();
  } catch (err) { toast(err.message); }
});

// ---------- Videos ----------
let videos = [];
let editingVideo = null;

async function loadVideos() {
  videos = (await api('/api/videos')).videos;
  renderVideos();
}

function renderVideos() {
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
  const box = $('#videos');
  box.innerHTML = videos.length ? '' : '<p class="empty">Noch keine Videos.</p>';
  for (const v of videos) {
    const el = document.createElement('article');
    el.className = 'video card';
    const player = v.file
      ? `<video controls preload="metadata" playsinline src="/uploads/${esc(v.file)}"></video>`
      : `<button class="yt-thumb" data-yt="${esc(v.youtube)}" aria-label="Video abspielen: ${esc(v.title)}">
           <img src="https://i.ytimg.com/vi/${esc(v.youtube)}/hqdefault.jpg" alt="" loading="lazy"><span class="play">▶</span>
         </button>`;
    el.innerHTML = `
      <div class="player">${player}</div>
      <div class="post-body">
        <time class="date-chip" datetime="${esc(v.date)}">
          <b>${new Date(v.date + 'T12:00:00').getDate()}</b>
          <span>${fmtDate(v.date, { month: 'short', year: 'numeric' })}</span>
        </time>
        <h3>${esc(v.title)}</h3>
        ${canEdit ? `<div class="row end">
          <button class="btn small ghost" data-vedit="${v.id}">Bearbeiten</button>
          <button class="btn small danger" data-vdel="${v.id}">Löschen</button>
        </div>` : ''}
      </div>`;
    box.appendChild(el);
  }
  box.querySelectorAll('.yt-thumb img').forEach(img => img.onerror = () => img.remove());
  // YouTube erst beim Klick laden (datensparsam, youtube-nocookie)
  box.querySelectorAll('[data-yt]').forEach(b => b.onclick = () => {
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${b.dataset.yt}?autoplay=1&rel=0`;
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.title = 'YouTube-Video';
    b.replaceWith(f);
  });
  box.querySelectorAll('[data-vedit]').forEach(b => b.onclick = () => openVideo(videos.find(v => v.id === b.dataset.vedit)));
  box.querySelectorAll('[data-vdel]').forEach(b => b.onclick = async () => {
    if (!confirm('Dieses Video wirklich löschen?')) return;
    try { await api(`/api/videos/${b.dataset.vdel}`, 'DELETE', {}); toast('Gelöscht'); loadVideos(); }
    catch (err) { toast(err.message); }
  });
}

function setSource(src) {
  $('#video-file-wrap').classList.toggle('hidden', src !== 'file');
  $('#video-yt-wrap').classList.toggle('hidden', src !== 'youtube');
}
$$('#video-form [name=source]').forEach(r => r.onchange = () => setSource(r.value));

function openVideo(v) {
  editingVideo = v || null;
  const f = $('#video-form');
  f.reset();
  $('#video-dialog-title').textContent = v ? 'Video bearbeiten' : 'Neues Video';
  f.title.value = v ? v.title : '';
  f.date.value = v ? v.date : new Date().toLocaleDateString('sv-SE');
  $('#video-source').classList.toggle('hidden', !!v);
  setSource(v ? 'none' : 'file');
  $('#video-progress').classList.add('hidden');
  $('#video-error').textContent = '';
  $('#video-save').disabled = false;
  $('#video-dialog').showModal();
}
$('#new-video-btn').onclick = () => openVideo(null);

function uploadVideo(file, title, date) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/videos/upload?title=${encodeURIComponent(title)}&date=${encodeURIComponent(date)}`);
    xhr.setRequestHeader('Content-Type', file.type);
    const bar = $('#video-progress');
    bar.classList.remove('hidden'); bar.value = 0;
    xhr.upload.onprogress = e => { if (e.lengthComputable) bar.value = Math.round(e.loaded / e.total * 100); };
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch {}
      xhr.status < 300 ? resolve(data) : reject(new Error(data.error || 'Upload fehlgeschlagen'));
    };
    xhr.onerror = () => reject(new Error('Upload fehlgeschlagen'));
    xhr.send(file);
  });
}

$('#video-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const err = $('#video-error');
  err.textContent = '';
  const title = f.title.value.trim(), date = f.date.value;
  try {
    $('#video-save').disabled = true;
    if (editingVideo) {
      await api(`/api/videos/${editingVideo.id}`, 'PUT', { title, date });
    } else if (f.source.value === 'youtube') {
      await api('/api/videos', 'POST', { title, date, youtube: f.youtube.value });
    } else {
      const file = f.file.files[0];
      if (!file) throw new Error('Bitte eine Video-Datei auswählen');
      if (file.size > 200 * 1024 * 1024) throw new Error('Video ist größer als 200 MB');
      await uploadVideo(file, title, date);
    }
    $('#video-dialog').close();
    toast('Gespeichert ✔');
    loadVideos();
  } catch (e2) { err.textContent = e2.message; }
  finally { $('#video-save').disabled = false; }
});

// ---------- Chat & Gruppen ----------
let chatTimer = null;
let chatLast = null;
let rooms = [];
let roomId = null;      // aktuell geöffneter Chat ('team' oder Gruppen-ID)
let pollCount = 0;
const isStaff = () => me && (me.role === 'admin' || me.role === 'team');
const currentRoom = () => rooms.find(r => r.id === roomId);

function chatTime(iso) {
  const d = new Date(iso), today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString('de-DE', today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function loadRooms() {
  rooms = (await api('/api/rooms')).rooms;
  if (!rooms.some(r => r.id === roomId)) roomId = rooms[0] ? rooms[0].id : null;
  renderRooms();
}

function renderRooms() {
  const ul = $('#room-list');
  ul.innerHTML = rooms.length ? '' : '<li class="empty">Du bist noch in keiner Gruppe.</li>';
  for (const r of rooms) {
    const li = document.createElement('li');
    li.innerHTML = `<button class="room${r.id === roomId ? ' active' : ''}">
      <span class="room-icon">${r.type === 'team' ? '💬' : '👥'}</span>
      <span class="room-name">${esc(r.name)}</span>
      ${r.type === 'group' ? `<span class="room-count">${r.count}</span>` : ''}</button>`;
    li.firstElementChild.onclick = () => openRoom(r.id);
    ul.appendChild(li);
  }
  renderRoomHeader();
}

function renderRoomHeader() {
  const r = currentRoom();
  const isGroup = r && r.type === 'group';
  $('#room-title').textContent = r ? r.name : 'Kein Chat';
  $('#room-info').textContent = !r ? '' : r.type === 'team'
    ? 'Nur für Admin und Team'
    : r.members ? r.members.map(m => m.name + (m.role === 'kind' ? ' (Kind)' : '')).join(', ') : `${r.count} Mitglieder`;
  $('#invite-btn').classList.toggle('hidden', !(isGroup && r.write));
  $('#rename-group-btn').classList.toggle('hidden', !(isGroup && me.role === 'admin'));
  $('#delete-group-btn').classList.toggle('hidden', !(isGroup && me.role === 'admin'));
  $('#chat-form').classList.toggle('hidden', !(r && r.write));
  $('#chat-readonly').classList.toggle('hidden', !(r && !r.write));
}

function openRoom(id) {
  roomId = id;
  chatLast = null;
  $('#chat-list').innerHTML = '';
  renderRooms();
  pollChat().then(() => { const l = $('#chat-list'); l.scrollTop = l.scrollHeight; });
}

function addChatMessages(msgs) {
  const list = $('#chat-list');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  const r = currentRoom();
  for (const m of msgs) {
    if (list.querySelector(`[data-id="${m.id}"]`)) continue;
    const mine = me && m.userid === me.userid;
    const el = document.createElement('div');
    el.className = 'msg' + (mine ? ' mine' : '');
    el.dataset.id = m.id;
    const canDel = r && r.write && (mine || me.role === 'admin');
    el.innerHTML = `
      <div class="msg-head"><b>${esc(m.name)}</b> <span class="badge ${esc(m.role)}">${ROLE_LABEL[m.role] || ''}</span> <time>${chatTime(m.time)}</time>
        ${canDel ? `<button class="msg-del" title="Löschen" aria-label="Nachricht löschen">✕</button>` : ''}</div>
      <div class="msg-text">${esc(m.text)}</div>`;
    const del = el.querySelector('.msg-del');
    if (del) del.onclick = async () => {
      if (!confirm('Nachricht löschen?')) return;
      try { await api(`/api/chat/${m.id}`, 'DELETE', {}); el.remove(); } catch (err) { toast(err.message); }
    };
    list.appendChild(el);
    chatLast = m.id;
  }
  if (!list.querySelector('.msg')) list.innerHTML = '<p class="empty">Noch keine Nachrichten.</p>';
  else list.querySelector('.empty')?.remove();
  if (atBottom || msgs.some(m => me && m.userid === me.userid)) list.scrollTop = list.scrollHeight;
}

async function pollChat() {
  if (!roomId) { $('#chat-list').innerHTML = '<p class="empty">Hier gibt es noch nichts zu lesen.</p>'; return; }
  const room = roomId;
  try {
    const { messages, ids } = await api(`/api/chat?room=${encodeURIComponent(room)}` + (chatLast ? `&after=${chatLast}` : ''));
    if (room !== roomId) return; // inzwischen anderen Chat geöffnet
    const keep = new Set(ids);
    $$('#chat-list .msg').forEach(el => { if (!keep.has(el.dataset.id)) el.remove(); });
    if (chatLast && !keep.has(chatLast)) { chatLast = null; $('#chat-list').innerHTML = ''; return pollChat(); }
    addChatMessages(messages);
  } catch {
    // Kein Zugang mehr (z. B. aus Gruppe entfernt) -> Liste neu laden
    await loadRooms().catch(() => {});
  }
}

async function tick() {
  // alle 15 s auch die Gruppenliste auffrischen (neue Einladungen)
  if (++pollCount % 5 === 0) { const before = roomId; await loadRooms().catch(() => {}); if (roomId !== before) return openRoom(roomId); }
  pollChat();
}

async function startChat() {
  if (chatTimer || !me) return;
  try { await loadRooms(); } catch (err) { toast(err.message); return; }
  openRoom(roomId);
  chatTimer = setInterval(tick, 3000);
}
function stopChat() { clearInterval(chatTimer); chatTimer = null; }

$('#chat-form').addEventListener('submit', async e => {
  e.preventDefault();
  const input = e.target.text;
  const text = input.value.trim();
  if (!text || !roomId) return;
  try {
    const { message } = await api('/api/chat', 'POST', { room: roomId, text });
    input.value = '';
    addChatMessages([message]);
  } catch (err) { toast(err.message); }
  input.focus();
});

// Gruppen verwalten (nur Admin)
$('#new-group-btn').onclick = async () => {
  const name = prompt('Name der neuen Gruppe:');
  if (!name || !name.trim()) return;
  try {
    const { group } = await api('/api/groups', 'POST', { name });
    await loadRooms(); openRoom(group.id); toast('Gruppe angelegt ✔');
  } catch (err) { toast(err.message); }
};
$('#rename-group-btn').onclick = async () => {
  const r = currentRoom(); if (!r) return;
  const name = prompt('Neuer Name der Gruppe:', r.name);
  if (!name || !name.trim()) return;
  try { await api(`/api/groups/${r.id}`, 'PUT', { name }); await loadRooms(); toast('Umbenannt ✔'); }
  catch (err) { toast(err.message); }
};
$('#delete-group-btn').onclick = async () => {
  const r = currentRoom(); if (!r) return;
  if (!confirm(`Gruppe „${r.name}“ mit allen Nachrichten löschen?`)) return;
  try { await api(`/api/groups/${r.id}`, 'DELETE', {}); roomId = null; await loadRooms(); openRoom(roomId); toast('Gruppe gelöscht'); }
  catch (err) { toast(err.message); }
};

// Einladen (Admin und Team)
async function renderInvite() {
  const r = currentRoom(); if (!r) return;
  $('#invite-group').textContent = r.name;
  const members = r.members || [];
  const ul = $('#member-list');
  ul.innerHTML = '';
  for (const m of members) {
    const li = document.createElement('li');
    const canRemove = me.role === 'admin' || m.role === 'kind' || m.userid === me.userid;
    li.innerHTML = `<span>${esc(m.name)} <small>(${esc(m.userid)})</small></span> <span class="badge ${esc(m.role)}">${ROLE_LABEL[m.role]}</span>
      ${canRemove ? `<button class="btn small danger">Entfernen</button>` : ''}`;
    const b = li.querySelector('button');
    if (b) b.onclick = async () => {
      try { await api(`/api/groups/${r.id}/members/${encodeURIComponent(m.userid)}`, 'DELETE', {}); await refreshInvite(); }
      catch (err) { $('#invite-error').textContent = err.message; }
    };
    ul.appendChild(li);
  }
  const { users } = await api('/api/members');
  const inGroup = new Set(members.map(m => m.userid));
  const free = users.filter(u => !inGroup.has(u.userid));
  const sel = $('#invite-select');
  sel.innerHTML = free.length ? '' : '<option value="">Alle sind schon dabei</option>';
  for (const [role, label] of [['kind', 'Kinder'], ['team', 'Team'], ['admin', 'Admin']]) {
    const list = free.filter(u => u.role === role);
    if (!list.length) continue;
    const og = document.createElement('optgroup'); og.label = label;
    for (const u of list) { const o = document.createElement('option'); o.value = u.userid; o.textContent = `${u.name} (${u.userid})`; og.appendChild(o); }
    sel.appendChild(og);
  }
}
async function refreshInvite() {
  const id = roomId;
  await loadRooms();
  if (roomId !== id) { $('#invite-dialog').close(); return openRoom(roomId); } // z. B. selbst entfernt
  await renderInvite();
}
$('#invite-btn').onclick = async () => {
  $('#invite-error').textContent = '';
  $('#kid-form').reset();
  try { await renderInvite(); $('#invite-dialog').showModal(); } catch (err) { toast(err.message); }
};
$('#invite-form').addEventListener('submit', async e => {
  e.preventDefault();
  const userid = $('#invite-select').value;
  if (!userid) return;
  try { await api(`/api/groups/${roomId}/members`, 'POST', { userid }); $('#invite-error').textContent = ''; await refreshInvite(); toast('Eingeladen ✔'); }
  catch (err) { $('#invite-error').textContent = err.message; }
});
$('#kid-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try {
    const { user } = await api('/api/users', 'POST', { userid: f.userid.value, name: f.name.value, pin: f.pin.value, role: 'kind' });
    await api(`/api/groups/${roomId}/members`, 'POST', { userid: user.userid });
    f.reset(); $('#invite-error').textContent = '';
    await refreshInvite(); toast(`${user.name} angelegt und eingeladen ✔`);
  } catch (err) { $('#invite-error').textContent = err.message; }
});

// ---------- Interne Post ----------
let mailBox = 'inbox';
let mails = [];
let mailTimer = null;
const fmtTime = iso => new Date(iso).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const person = i => `${esc(i.name)}${i.role === 'kind' ? ' (Kind)' : ''}`;

function setUnread(n) {
  for (const el of [$('#mail-badge'), $('#inbox-count')]) { el.textContent = n; el.classList.toggle('hidden', !n); }
}

async function loadMail() {
  if (!me) return;
  try {
    const data = await api(`/api/mail?box=${mailBox}`);
    mails = data.mails; setUnread(data.unread);
    renderMail();
  } catch (err) { toast(err.message); }
}

async function checkUnread() {
  if (!me) return;
  try { setUnread((await api('/api/mail?box=inbox')).unread); } catch {}
}
function startMailCheck() { stopMailCheck(); checkUnread(); mailTimer = setInterval(checkUnread, 30000); }
function stopMailCheck() { clearInterval(mailTimer); mailTimer = null; setUnread(0); }

function renderMail() {
  const box = $('#mail-list');
  box.innerHTML = mails.length ? '' : `<p class="empty">${mailBox === 'sent' ? 'Noch nichts gesendet.' : 'Keine Nachrichten. 📭'}</p>`;
  for (const m of mails) {
    const row = document.createElement('button');
    row.className = 'mail-row' + (m.unread ? ' unread' : '');
    const who = mailBox === 'sent' ? 'An: ' + m.toInfo.map(person).join(', ') : person(m.fromInfo);
    row.innerHTML = `<span class="mail-icon">${m.unread ? '✉️' : '📄'}</span>
      <span class="mail-who">${who}</span>
      <span class="mail-subj"><b>${esc(m.subject)}</b> <span class="mail-snip">– ${esc(m.text.slice(0, 80))}</span></span>
      <time>${fmtTime(m.time)}</time>`;
    row.onclick = () => openMail(m);
    box.appendChild(row);
  }
}

$$('.mail-tabs .tab').forEach(t => t.onclick = () => {
  mailBox = t.dataset.box;
  $$('.mail-tabs .tab').forEach(x => x.classList.toggle('active', x === t));
  loadMail();
});

let openMailItem = null;
async function openMail(m) {
  openMailItem = m;
  $('#mr-subject').textContent = m.subject;
  $('#mr-from').innerHTML = person(m.fromInfo);
  $('#mr-to').innerHTML = m.toInfo.map(person).join(', ');
  $('#mr-time').textContent = fmtTime(m.time);
  $('#mr-text').textContent = m.text;
  const staff = me.role === 'admin' || me.role === 'team';
  $('#mr-reply').classList.toggle('hidden', !(staff && m.fromInfo.userid !== me.userid));
  $('#mail-read').showModal();
  if (m.unread) { try { await api(`/api/mail/${m.id}/read`, 'POST', {}); m.unread = false; renderMail(); checkUnread(); } catch {} }
}
$('#mr-delete').onclick = async () => {
  if (!openMailItem || !confirm('Nachricht löschen?')) return;
  try { await api(`/api/mail/${openMailItem.id}`, 'DELETE', {}); $('#mail-read').close(); toast('Gelöscht'); loadMail(); }
  catch (err) { toast(err.message); }
};
$('#mr-reply').onclick = () => {
  const m = openMailItem; $('#mail-read').close();
  const quote = m.text.split('\n').map(l => '> ' + l).join('\n');
  openWrite([m.fromInfo.userid], (m.subject.startsWith('Re: ') ? '' : 'Re: ') + m.subject, `\n\n${m.fromInfo.name} schrieb am ${fmtTime(m.time)}:\n${quote}`);
};

// Schreiben (Admin und Team)
async function openWrite(to = [], subject = '', text = '') {
  const f = $('#mail-form');
  f.reset(); $('#mw-error').textContent = '';
  f.subject.value = subject; f.text.value = text;
  let users = [], groups = [];
  try {
    users = (await api('/api/members')).users.filter(u => u.userid !== me.userid);
    groups = (await api('/api/rooms')).rooms.filter(r => r.type === 'group');
  } catch (err) { toast(err.message); return; }
  const box = $('#mw-to'); box.innerHTML = '';
  for (const [role, label] of [['team', 'Team'], ['admin', 'Admin'], ['kind', 'Kinder']]) {
    const list = users.filter(u => u.role === role);
    if (!list.length) continue;
    const fs = document.createElement('fieldset');
    fs.innerHTML = `<legend>${label}</legend>` + list.map(u =>
      `<label class="check"><input type="checkbox" name="to" value="${esc(u.userid)}" data-role="${role}" ${to.includes(u.userid) ? 'checked' : ''}> ${esc(u.name)}</label>`).join('');
    box.appendChild(fs);
  }
  // Schnellauswahl: ganze Rollen oder Gruppen
  const quick = $('#mw-quick'); quick.innerHTML = '';
  const addQuick = (label, ids) => {
    if (!ids.length) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = label;
    b.onclick = () => box.querySelectorAll('input[name=to]').forEach(c => { if (ids.includes(c.value)) c.checked = true; });
    quick.appendChild(b);
  };
  addQuick('+ Alle Team', users.filter(u => u.role !== 'kind').map(u => u.userid));
  addQuick('+ Alle Kinder', users.filter(u => u.role === 'kind').map(u => u.userid));
  for (const g of groups) addQuick('+ 👥 ' + g.name, (g.members || []).map(x => x.userid));
  if (!users.length) box.innerHTML = '<p class="empty">Noch keine anderen Benutzer.</p>';
  $('#mail-write').showModal();
  (to.length ? f.text : f.subject).focus();
  if (to.length) f.text.setSelectionRange(0, 0);
}
$('#new-mail-btn').onclick = () => openWrite();

$('#mail-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const to = [...$$('#mw-to input[name=to]:checked')].map(c => c.value);
  $('#mw-send').disabled = true;
  try {
    await api('/api/mail', 'POST', { to, subject: f.subject.value, text: f.text.value });
    $('#mail-write').close(); toast('Gesendet ✔');
    if ($('#view-mail').classList.contains('hidden') === false) loadMail();
  } catch (err) { $('#mw-error').textContent = err.message; }
  finally { $('#mw-send').disabled = false; }
});

// ---------- Musik ----------
let tracks = [];
let queue = [];          // Abspielliste (IDs)
let qIndex = -1;
let editingTrack = null;
const audio = $('#audio');
const fmtSec = s => !isFinite(s) ? '0:00' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const nowTrack = () => tracks.find(t => t.id === queue[qIndex]);

async function loadMusic() {
  tracks = (await api('/api/music')).tracks;
  queue = queue.filter(id => tracks.some(t => t.id === id)); // gelöschte Lieder raus
  renderMusic();
}

function renderMusic() {
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
  const ol = $('#music-list');
  ol.innerHTML = tracks.length ? '' : '<li class="empty">Noch keine Musik. 🎵</li>';
  const cur = nowTrack();
  tracks.forEach((t, i) => {
    const li = document.createElement('li');
    const playing = cur && cur.id === t.id;
    li.className = 'track' + (playing ? ' playing' : '');
    li.innerHTML = `
      <button class="track-play" aria-label="${playing && !audio.paused ? 'Pause' : 'Abspielen'}: ${esc(t.title)}">${playing && !audio.paused ? '❚❚' : '▶'}</button>
      <span class="track-no">${i + 1}</span>
      <span class="track-info"><b>${esc(t.title)}</b>${t.artist ? `<small>${esc(t.artist)}</small>` : ''}</span>
      <span class="track-format">${esc(t.format.toUpperCase())}</span>
      ${canEdit ? `<span class="track-actions">
        <button class="btn small ghost" data-medit="${t.id}">Bearbeiten</button>
        <button class="btn small danger" data-mdel="${t.id}">Löschen</button></span>` : ''}`;
    li.querySelector('.track-play').onclick = () => playing ? togglePlay() : playFrom(i);
    ol.appendChild(li);
  });
  ol.querySelectorAll('[data-medit]').forEach(b => b.onclick = () => openMusic(tracks.find(t => t.id === b.dataset.medit)));
  ol.querySelectorAll('[data-mdel]').forEach(b => b.onclick = async () => {
    if (!confirm('Dieses Lied wirklich löschen?')) return;
    const cur = nowTrack();
    if (cur && cur.id === b.dataset.mdel) { audio.pause(); closePlayer(); }
    try { await api(`/api/music/${b.dataset.mdel}`, 'DELETE', {}); toast('Gelöscht'); loadMusic(); }
    catch (err) { toast(err.message); }
  });
}

function playFrom(i) {
  queue = tracks.map(t => t.id);
  qIndex = i;
  startTrack();
}
function startTrack() {
  const t = nowTrack();
  if (!t) return closePlayer();
  audio.src = '/uploads/' + t.file;
  $('#pl-seek').value = 0; $('#pl-cur').textContent = '0:00'; $('#pl-dur').textContent = '0:00';
  $('#pl-title').textContent = t.title;
  $('#pl-artist').textContent = t.artist ? '– ' + t.artist : '';
  $('#player').classList.remove('hidden');
  document.body.classList.add('has-player');
  audio.play().catch(() => {});
  renderMusic();
}
function togglePlay() { if (!audio.src) return; audio.paused ? audio.play().catch(() => {}) : audio.pause(); }
function step(d) {
  if (!queue.length) return;
  if (d < 0 && audio.currentTime > 3) { audio.currentTime = 0; return; } // erst an den Anfang
  qIndex = (qIndex + d + queue.length) % queue.length;
  startTrack();
}
function closePlayer() {
  audio.pause(); audio.removeAttribute('src'); audio.load();
  qIndex = -1;
  $('#player').classList.add('hidden');
  document.body.classList.remove('has-player');
  renderMusic();
}

$('#play-all-btn').onclick = () => tracks.length ? playFrom(0) : toast('Noch keine Musik');
$('#pl-play').onclick = togglePlay;
$('#pl-prev').onclick = () => step(-1);
$('#pl-next').onclick = () => step(1);
$('#pl-close').onclick = closePlayer;
$('#pl-vol').oninput = e => { audio.volume = e.target.value; };
audio.volume = 0.8;
let seeking = false;
$('#pl-seek').oninput = () => { seeking = true; $('#pl-cur').textContent = fmtSec($('#pl-seek').value / 1000 * audio.duration); };
$('#pl-seek').onchange = () => { if (isFinite(audio.duration)) audio.currentTime = $('#pl-seek').value / 1000 * audio.duration; seeking = false; };
audio.addEventListener('timeupdate', () => {
  if (seeking) return;
  $('#pl-cur').textContent = fmtSec(audio.currentTime);
  $('#pl-seek').value = audio.duration ? Math.round(audio.currentTime / audio.duration * 1000) : 0;
});
audio.addEventListener('loadedmetadata', () => { $('#pl-dur').textContent = fmtSec(audio.duration); });
audio.addEventListener('ended', () => { if (qIndex < queue.length - 1) step(1); else { renderMusic(); } });
for (const ev of ['play', 'pause']) audio.addEventListener(ev, () => {
  const playing = !audio.paused;
  $('#pl-play').textContent = playing ? '❚❚' : '▶';
  $('#pl-play').setAttribute('aria-label', playing ? 'Pause' : 'Abspielen');
  renderMusic();
});
audio.addEventListener('error', () => { if (audio.getAttribute('src')) toast('Lied konnte nicht abgespielt werden'); });

// Hochladen (Admin und Team) – nur MP3 und WAV
const AUDIO_EXT = { mp3: 'audio/mpeg', wav: 'audio/wav' };
const audioType = f => AUDIO_EXT[(f.name.split('.').pop() || '').toLowerCase()];
const nameToTitle = n => n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();

function openMusic(t) {
  editingTrack = t || null;
  const f = $('#music-form');
  f.reset();
  $('#music-dialog-title').textContent = t ? 'Lied bearbeiten' : 'Musik hochladen';
  $('#music-save').textContent = t ? 'Speichern' : 'Hochladen';
  $('#music-file-wrap').classList.toggle('hidden', !!t);
  $('#music-title-wrap').classList.remove('hidden');
  f.title.value = t ? t.title : ''; f.artist.value = t ? t.artist : '';
  $('#music-files').innerHTML = '';
  $('#music-progress').classList.add('hidden');
  $('#music-error').textContent = '';
  $('#music-save').disabled = false;
  $('#music-dialog').showModal();
}
$('#new-music-btn').onclick = () => openMusic(null);

$('#music-form').files.addEventListener('change', e => {
  const files = [...e.target.files];
  const ul = $('#music-files');
  ul.innerHTML = files.map(f => `<li class="${audioType(f) ? '' : 'bad'}">${audioType(f) ? '🎵' : '⛔'} ${esc(f.name)}
    <small>${(f.size / 1024 / 1024).toFixed(1)} MB${audioType(f) ? '' : ' – nur MP3 und WAV erlaubt'}</small></li>`).join('');
  // Bei mehreren Dateien wird der Titel aus dem Dateinamen genommen
  $('#music-title-wrap').classList.toggle('hidden', files.length > 1);
  if (files.length === 1 && !$('#music-form').title.value) $('#music-form').title.value = nameToTitle(files[0].name);
});

function uploadTrack(file, title, artist, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/music/upload?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`);
    xhr.setRequestHeader('Content-Type', audioType(file));
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch {}
      xhr.status < 300 ? resolve(data) : reject(new Error(data.error || 'Upload fehlgeschlagen'));
    };
    xhr.onerror = () => reject(new Error('Upload fehlgeschlagen'));
    xhr.send(file);
  });
}

$('#music-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = $('#music-error'), bar = $('#music-progress');
  err.textContent = '';
  const artist = f.artist.value.trim();
  $('#music-save').disabled = true;
  try {
    if (editingTrack) {
      await api(`/api/music/${editingTrack.id}`, 'PUT', { title: f.title.value, artist });
    } else {
      const files = [...f.files.files];
      if (!files.length) throw new Error('Bitte mindestens eine MP3- oder WAV-Datei auswählen');
      const bad = files.filter(x => !audioType(x));
      if (bad.length) throw new Error('Nur MP3 und WAV erlaubt: ' + bad.map(x => x.name).join(', '));
      const big = files.filter(x => x.size > 100 * 1024 * 1024);
      if (big.length) throw new Error('Größer als 100 MB: ' + big.map(x => x.name).join(', '));
      bar.classList.remove('hidden'); bar.value = 0;
      const failed = [];
      for (let i = 0; i < files.length; i++) {
        const title = files.length === 1 && f.title.value.trim() ? f.title.value.trim() : nameToTitle(files[i].name);
        try { await uploadTrack(files[i], title, artist, p => { bar.value = Math.round((i + p) / files.length * 100); }); }
        catch (e2) { failed.push(`${files[i].name}: ${e2.message}`); }
      }
      bar.value = 100;
      if (failed.length) { err.textContent = failed.join(' · '); loadMusic(); return; }
    }
    $('#music-dialog').close();
    toast(editingTrack ? 'Gespeichert ✔' : 'Musik hochgeladen ✔');
    loadMusic();
  } catch (e2) { err.textContent = e2.message; }
  finally { $('#music-save').disabled = false; }
});

// ---------- Wetter ----------
// WMO-Wettercodes -> Text und Symbol
const WMO = {
  0: ['Klar', '☀️', '🌙'], 1: ['Überwiegend klar', '🌤️', '🌙'], 2: ['Teilweise bewölkt', '⛅', '☁️'], 3: ['Bewölkt', '☁️', '☁️'],
  45: ['Nebel', '🌫️'], 48: ['Reifnebel', '🌫️'],
  51: ['Leichter Nieselregen', '🌦️'], 53: ['Nieselregen', '🌦️'], 55: ['Starker Nieselregen', '🌧️'],
  56: ['Gefrierender Nieselregen', '🌧️'], 57: ['Gefrierender Nieselregen', '🌧️'],
  61: ['Leichter Regen', '🌦️'], 63: ['Regen', '🌧️'], 65: ['Starker Regen', '🌧️'],
  66: ['Gefrierender Regen', '🌧️'], 67: ['Gefrierender Regen', '🌧️'],
  71: ['Leichter Schneefall', '🌨️'], 73: ['Schneefall', '🌨️'], 75: ['Starker Schneefall', '❄️'], 77: ['Schneegriesel', '🌨️'],
  80: ['Regenschauer', '🌦️'], 81: ['Regenschauer', '🌧️'], 82: ['Heftige Regenschauer', '⛈️'],
  85: ['Schneeschauer', '🌨️'], 86: ['Starke Schneeschauer', '❄️'],
  95: ['Gewitter', '⛈️'], 96: ['Gewitter mit Hagel', '⛈️'], 99: ['Starkes Gewitter mit Hagel', '⛈️'],
};
const wmo = (code, day = true) => { const w = WMO[code] || ['Unbekannt', '🌡️']; return { text: w[0], icon: !day && w[2] ? w[2] : w[1] }; };
const deg = n => `${Math.round(n)}°`;

async function loadWeather() {
  const box = $('#weather');
  try {
    const w = await api('/api/weather');
    const c = w.current, now = wmo(c.code, c.day);
    const dayName = (iso, i) => i === 0 ? 'Heute' : i === 1 ? 'Morgen' : new Date(iso + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' });
    box.innerHTML = `
      <div class="w-now">
        <span class="w-icon" aria-hidden="true">${now.icon}</span>
        <div>
          <div class="w-place">Wetter in ${esc(w.place)}</div>
          <div class="w-temp">${deg(c.temp)}</div>
          <div class="w-text">${now.text}</div>
          <div class="w-meta">Gefühlt ${deg(c.feels)} · Wind ${Math.round(c.wind)} km/h · Luftfeuchte ${Math.round(c.humidity)} %</div>
        </div>
      </div>
      <ol class="w-days">${w.days.map((d, i) => {
        const x = wmo(d.code);
        return `<li title="${x.text}"><b>${dayName(d.date, i)}</b><span class="w-dicon" aria-hidden="true">${x.icon}</span>
          <span class="w-range"><b>${deg(d.max)}</b> / ${deg(d.min)}</span>
          <small>${d.rain == null ? '' : '💧 ' + d.rain + ' %'}</small><span class="sr-only">${x.text}</span></li>`;
      }).join('')}</ol>
      <div class="w-src">Stand ${new Date(w.updated).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr · Daten: Open-Meteo.com</div>`;
    box.classList.remove('hidden');
  } catch {
    box.classList.add('hidden'); // ohne Wetter einfach ausblenden
  }
}

// ---------- Mentor*innen ----------
let mentors = [];
let editingMentor = null;
const AVATAR_COLORS = ['#ff7a59', '#2bb3a3', '#5a72e8', '#8b5cf6', '#ffb020', '#e5484d'];
const initials = n => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
const avatarColor = n => AVATAR_COLORS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];

async function loadMentors() {
  mentors = (await api('/api/mentors')).mentors;
  renderMentors();
}

function renderMentors() {
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
  const box = $('#mentors');
  box.innerHTML = mentors.length ? '' : '<p class="empty">Noch keine Mentor*innen eingetragen.</p>';
  for (const m of mentors) {
    const el = document.createElement('article');
    el.className = 'mentor card';
    el.innerHTML = `
      ${m.image
        ? `<img class="mentor-photo" src="/uploads/${esc(m.image)}" alt="Foto von ${esc(m.name)}" loading="lazy">`
        : `<div class="mentor-photo mentor-initials" style="background:${avatarColor(m.name)}" aria-hidden="true">${esc(initials(m.name))}</div>`}
      <h3>${esc(m.name)}</h3>
      ${m.topic ? `<p class="mentor-topic">${esc(m.topic)}</p>` : ''}
      ${m.text ? `<p class="mentor-text">${esc(m.text).replace(/\n/g, '<br>')}</p>` : ''}
      ${canEdit ? `<div class="row end">
        <button class="btn small ghost" data-tedit="${m.id}">Bearbeiten</button>
        <button class="btn small danger" data-tdel="${m.id}">Löschen</button></div>` : ''}`;
    box.appendChild(el);
  }
  box.querySelectorAll('.mentor-photo[src]').forEach(img => img.onclick = () => openLightbox(img.src, img.alt));
  box.querySelectorAll('[data-tedit]').forEach(b => b.onclick = () => openMentor(mentors.find(m => m.id === b.dataset.tedit)));
  box.querySelectorAll('[data-tdel]').forEach(b => b.onclick = async () => {
    const m = mentors.find(x => x.id === b.dataset.tdel);
    if (!confirm(`${m.name} wirklich von der Seite entfernen?`)) return;
    try { await api(`/api/mentors/${m.id}`, 'DELETE', {}); toast('Entfernt'); loadMentors(); }
    catch (err) { toast(err.message); }
  });
}

function openMentor(m) {
  editingMentor = m || null;
  const f = $('#mentor-form');
  f.reset();
  $('#mentor-dialog-title').textContent = m ? 'Mentor*in bearbeiten' : 'Mentor*in eintragen';
  f.name.value = m ? m.name : ''; f.topic.value = m ? m.topic : ''; f.text.value = m ? m.text : '';
  const prev = $('#mentor-preview');
  prev.classList.toggle('hidden', !(m && m.image));
  if (m && m.image) prev.src = '/uploads/' + m.image;
  $('#mentor-remove-wrap').classList.toggle('hidden', !(m && m.image));
  $('#mentor-error').textContent = '';
  $('#mentor-save').disabled = false;
  $('#mentor-dialog').showModal();
}
$('#new-mentor-btn').onclick = () => openMentor(null);
$('#mentor-form').image.addEventListener('change', e => {
  const file = e.target.files[0]; if (!file) return;
  const prev = $('#mentor-preview'); prev.src = URL.createObjectURL(file); prev.classList.remove('hidden');
});
$('#mentor-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, file = f.image.files[0];
  $('#mentor-save').disabled = true;
  try {
    const body = { name: f.name.value, topic: f.topic.value, text: f.text.value, removeImage: f.removeImage.checked,
      image: file ? await shrinkImage(file) : undefined };
    await api(editingMentor ? `/api/mentors/${editingMentor.id}` : '/api/mentors', editingMentor ? 'PUT' : 'POST', body);
    $('#mentor-dialog').close(); toast('Gespeichert ✔'); loadMentors();
  } catch (err) { $('#mentor-error').textContent = err.message; }
  finally { $('#mentor-save').disabled = false; }
});

// ---------- Dateien (hochladen, ändern, löschen: Admin und Team) ----------
let files = [];
let editingFile = null;
const FILE_EXT = ['pdf', 'txt', 'csv', 'md', 'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'mp3', 'wav', 'mp4', 'mov', 'webm', 'zip',
  'stl', 'obj', '3mf', 'gcode', 'dxf', 'sb3', 'ino', 'py', 'hex'];
const MAX_FILE_MB = 100;
const fileExt = n => ((/\.([a-z0-9]{1,5})$/i.exec(n) || [])[1] || '').toLowerCase();
const FILE_ICON = ext =>
  ext === 'pdf' ? '📕' :
  ['doc', 'docx', 'odt', 'rtf', 'txt', 'md'].includes(ext) ? '📄' :
  ['xls', 'xlsx', 'ods', 'csv'].includes(ext) ? '📊' :
  ['ppt', 'pptx', 'odp'].includes(ext) ? '📽️' :
  ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext) ? '🖼️' :
  ['mp3', 'wav'].includes(ext) ? '🎵' :
  ['mp4', 'mov', 'webm'].includes(ext) ? '🎬' :
  ext === 'zip' ? '🗜️' :
  ['stl', 'obj', '3mf', 'gcode', 'dxf'].includes(ext) ? '🧊' :
  ['sb3', 'ino', 'py', 'hex'].includes(ext) ? '💻' : '📁';
const VIS_LABEL = { login: '👥 Nur Eingeloggte', staff: '🔒 Nur Admin & Team' };
const fmtSize = b => b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';

async function loadFiles() {
  try { files = (await api('/api/files')).files; } catch { files = []; }
  renderFiles();
}
function renderFiles() {
  const list = $('#file-list');
  const q = $('#file-search').value.trim().toLowerCase();
  const shown = q ? files.filter(f => (f.title + ' ' + f.text + ' ' + f.name).toLowerCase().includes(q)) : files;
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
  if (!shown.length) {
    list.innerHTML = `<li class="empty">${q ? 'Keine Datei gefunden.' : 'Noch keine Dateien.'}${!me && !q ? ' Nach dem Login siehst du vielleicht weitere Dateien.' : ''}</li>`;
    return;
  }
  list.innerHTML = shown.map(f => `
    <li class="file card">
      <span class="file-icon" aria-hidden="true">${FILE_ICON(f.ext)}</span>
      <div class="file-info">
        <h3>${esc(f.title)} ${VIS_LABEL[f.visibility] ? `<span class="file-vis ${f.visibility}">${VIS_LABEL[f.visibility]}</span>` : ''}</h3>
        ${f.text ? `<p class="file-text">${esc(f.text)}</p>` : ''}
        <p class="meta">${esc(f.name)} · ${fmtSize(f.size)} · ${fmtDate(f.added)}</p>
      </div>
      <div class="file-actions">
        <a class="btn small" href="/api/files/${f.id}/download" download>⬇ Herunterladen</a>
        ${canEdit ? `<button class="btn small ghost" data-edit-file="${f.id}" aria-label="Bearbeiten">✏️</button>
        <button class="btn small danger" data-del-file="${f.id}" aria-label="Löschen">🗑️</button>` : ''}
      </div>
    </li>`).join('');
  list.querySelectorAll('[data-edit-file]').forEach(b => b.onclick = () => openFile(files.find(x => x.id === b.dataset.editFile)));
  list.querySelectorAll('[data-del-file]').forEach(b => b.onclick = async () => {
    const f = files.find(x => x.id === b.dataset.delFile);
    if (!confirm(`„${f.title}“ wirklich löschen?`)) return;
    try { await api(`/api/files/${f.id}`, 'DELETE', {}); toast('Gelöscht'); loadFiles(); }
    catch (err) { toast(err.message); }
  });
}
$('#file-search').addEventListener('input', renderFiles);

function openFile(f) {
  editingFile = f || null;
  const form = $('#file-form');
  form.reset();
  $('#file-dialog-title').textContent = f ? 'Datei bearbeiten' : 'Datei hochladen';
  $('#file-save').textContent = f ? 'Speichern' : 'Hochladen';
  $('#file-input-wrap').classList.toggle('hidden', !!f);
  $('#file-types').classList.toggle('hidden', !!f);
  $('#file-title-wrap').classList.remove('hidden');
  if (f) { form.title.value = f.title; form.text.value = f.text; form.visibility.value = f.visibility; }
  $('#file-picked').innerHTML = '';
  $('#file-progress').classList.add('hidden');
  $('#file-error').textContent = '';
  $('#file-save').disabled = false;
  $('#file-dialog').showModal();
}
$('#new-file-btn').onclick = () => openFile(null);
$('#file-types').textContent = 'Erlaubt: ' + FILE_EXT.map(e => e.toUpperCase()).join(', ');
$('#file-form').querySelector('[name=files]').setAttribute('accept', FILE_EXT.map(e => '.' + e).join(','));

const fileProblem = f => !FILE_EXT.includes(fileExt(f.name)) ? 'Dateityp nicht erlaubt' : f.size > MAX_FILE_MB * 1024 * 1024 ? `größer als ${MAX_FILE_MB} MB` : f.size === 0 ? 'leere Datei' : '';
$('#file-form').querySelector('[name=files]').addEventListener('change', e => {
  const picked = [...e.target.files];
  $('#file-picked').innerHTML = picked.map(f => {
    const bad = fileProblem(f);
    return `<li class="${bad ? 'bad' : ''}">${bad ? '⛔' : FILE_ICON(fileExt(f.name))} ${esc(f.name)} <small>${fmtSize(f.size)}${bad ? ' – ' + bad : ''}</small></li>`;
  }).join('');
  $('#file-title-wrap').classList.toggle('hidden', picked.length > 1);
  const form = $('#file-form');
  if (picked.length === 1 && !form.title.value) form.title.value = picked[0].name.replace(/\.[^.]+$/, '');
});

function uploadFile(file, meta, onProgress) {
  return new Promise((resolve, reject) => {
    const q = new URLSearchParams({ name: file.name, title: meta.title, text: meta.text, visibility: meta.visibility });
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files/upload?' + q);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch {}
      xhr.status < 300 ? resolve(data) : reject(new Error(data.error || 'Upload fehlgeschlagen'));
    };
    xhr.onerror = () => reject(new Error('Upload fehlgeschlagen'));
    xhr.send(file);
  });
}

$('#file-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, err = $('#file-error'), bar = $('#file-progress');
  err.textContent = '';
  const text = form.text.value.trim(), visibility = form.visibility.value;
  $('#file-save').disabled = true;
  try {
    if (editingFile) {
      await api(`/api/files/${editingFile.id}`, 'PUT', { title: form.title.value, text, visibility });
    } else {
      const picked = [...form.files.files];
      if (!picked.length) throw new Error('Bitte mindestens eine Datei auswählen');
      const bad = picked.filter(fileProblem);
      if (bad.length) throw new Error(bad.map(f => `${f.name}: ${fileProblem(f)}`).join(' · '));
      bar.classList.remove('hidden'); bar.value = 0;
      const failed = [];
      for (let i = 0; i < picked.length; i++) {
        const title = picked.length === 1 && form.title.value.trim() ? form.title.value.trim() : picked[i].name.replace(/\.[^.]+$/, '');
        try { await uploadFile(picked[i], { title, text, visibility }, p => { bar.value = Math.round((i + p) / picked.length * 100); }); }
        catch (e2) { failed.push(`${picked[i].name}: ${e2.message}`); }
      }
      bar.value = 100;
      if (failed.length) { err.textContent = failed.join(' · '); loadFiles(); return; }
    }
    $('#file-dialog').close();
    toast(editingFile ? 'Gespeichert ✔' : 'Hochgeladen ✔');
    loadFiles();
  } catch (e2) { err.textContent = e2.message; }
  finally { $('#file-save').disabled = false; }
});

// ---------- Start ----------
(async () => {
  showDates();
  me = (await api('/api/me')).user;
  applyRole();
  if (me) startMailCheck();
  loadWeather(); setInterval(loadWeather, 15 * 60 * 1000);
  await Promise.all([loadPosts(), loadVideos(), loadImages(), loadMusic(), loadMentors(), loadFiles()]);
})();
