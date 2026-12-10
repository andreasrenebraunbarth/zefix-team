'use strict';
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
let me = null;
let posts = [];
let editingId = null;

const ROLE_LABEL = { admin: 'Admin', team: 'Team' };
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
  $('#footer-date').textContent = 'Stand: ' + now.toLocaleDateString('de-DE');
  $('#year').textContent = now.getFullYear();
}

// ---------- Rollen / Ansicht ----------
function applyRole() {
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
  $$('.edit-only').forEach(e => e.classList.toggle('hidden', !canEdit));
  $$('.admin-only').forEach(e => e.classList.toggle('hidden', !(me && me.role === 'admin')));
  $('#login-btn').classList.toggle('hidden', !!me);
  $('#logout-btn').classList.toggle('hidden', !me);
  const badge = $('#role-badge');
  badge.className = 'badge ' + (me ? me.role : 'kinder');
  badge.textContent = me ? `${ROLE_LABEL[me.role]}: ${me.name}` : 'Kinder-Ansicht';
  if (me) {
    $('#me-name').textContent = me.name; $('#me-userid').textContent = me.userid; $('#me-role').textContent = ROLE_LABEL[me.role];
  }
  const active = document.querySelector('.nav-btn.active');
  if (active && active.classList.contains('hidden')) show('news');
  renderPosts();
}

function show(view) {
  $$('.view').forEach(v => v.classList.add('hidden'));
  $('#view-' + view).classList.remove('hidden');
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'admin') loadUsers();
}
$$('[data-view]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); show(b.dataset.view); }));

// ---------- Beiträge ----------
async function loadPosts() {
  posts = (await api('/api/posts')).posts;
  renderPosts();
}

function renderPosts() {
  const canEdit = me && (me.role === 'admin' || me.role === 'team');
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

  const gal = $('#gallery');
  const withImg = posts.filter(p => p.image);
  gal.innerHTML = withImg.length ? '' : '<p class="empty">Noch keine Bilder.</p>';
  for (const p of withImg) {
    const f = document.createElement('figure');
    f.innerHTML = `<img src="/uploads/${esc(p.image)}" alt="${esc(p.title)}" loading="lazy"><figcaption>${esc(p.title)}<br><small>${fmtDate(p.date)}</small></figcaption>`;
    f.onclick = () => openLightbox('/uploads/' + p.image, `${p.title} · ${fmtDate(p.date)}`);
    gal.appendChild(f);
  }
}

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
  } catch (err) { $('#login-error').textContent = err.message; }
});
$('#logout-btn').onclick = async () => { await api('/api/logout', 'POST', {}); me = null; applyRole(); toast('Ausgeloggt'); };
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

// ---------- Start ----------
(async () => {
  showDates();
  me = (await api('/api/me')).user;
  applyRole();
  await loadPosts();
})();
