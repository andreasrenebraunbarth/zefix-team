// Kleine Spiele – laufen komplett im Browser, Rekorde nur lokal (localStorage)
(() => {
  const $ = s => document.querySelector(s);
  const rnd = n => Math.floor(Math.random() * n);
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const getBest = k => { try { const v = localStorage.getItem('zefix-' + k); return v === null ? null : Number(v); } catch { return null; } };
  const setBest = (k, v) => { try { localStorage.setItem('zefix-' + k, String(v)); } catch { /* privat-modus */ } };
  const showBest = (el, v) => { $(el).textContent = v === null ? '–' : v; };

  // ---------- Umschalten zwischen Spielen ----------
  document.querySelectorAll('.game-tab').forEach(tab => tab.addEventListener('click', () => {
    stopCatch();
    document.querySelectorAll('.game-tab').forEach(t => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.game').forEach(g => g.classList.toggle('hidden', g.id !== 'game-' + tab.dataset.game));
  }));

  // ---------- Memory ----------
  const SYMBOLS = ['🤖', '🔌', '💡', '🔋', '🛰️', '🔧', '🎮', '🚀'];
  const NAMES = { '🤖': 'Roboter', '🔌': 'Stecker', '💡': 'Glühbirne', '🔋': 'Batterie', '🛰️': 'Satellit', '🔧': 'Schraubenschlüssel', '🎮': 'Controller', '🚀': 'Rakete' };
  let mem = {};
  function newMemory() {
    mem = { cards: shuffle([...SYMBOLS, ...SYMBOLS]), open: [], found: 0, moves: 0, lock: false };
    const grid = $('#mem-grid');
    grid.replaceChildren(...mem.cards.map((sym, i) => {
      const b = document.createElement('button');
      b.className = 'mem-card';
      b.dataset.i = i;
      b.setAttribute('aria-label', 'Verdeckte Karte');
      b.innerHTML = '<span class="mem-back">?</span><span class="mem-front"></span>';
      b.querySelector('.mem-front').textContent = sym;
      b.addEventListener('click', () => flip(b));
      return b;
    }));
    $('#mem-moves').textContent = 0; $('#mem-pairs').textContent = 0; $('#mem-msg').textContent = '';
    showBest('#mem-best', getBest('mem'));
  }
  function flip(b) {
    if (mem.lock || b.classList.contains('open')) return;
    b.classList.add('open');
    b.setAttribute('aria-label', NAMES[mem.cards[b.dataset.i]]);
    mem.open.push(b);
    if (mem.open.length < 2) return;
    mem.moves++; $('#mem-moves').textContent = mem.moves;
    const [a, c] = mem.open;
    if (mem.cards[a.dataset.i] === mem.cards[c.dataset.i]) {
      a.classList.add('found'); c.classList.add('found');
      mem.open = []; mem.found++; $('#mem-pairs').textContent = mem.found;
      if (mem.found === SYMBOLS.length) {
        const best = getBest('mem');
        let msg = `🎉 Geschafft in ${mem.moves} Zügen!`;
        if (best === null || mem.moves < best) { setBest('mem', mem.moves); showBest('#mem-best', mem.moves); msg += ' Neuer Rekord! 🏆'; }
        $('#mem-msg').textContent = msg;
      }
    } else {
      mem.lock = true;
      setTimeout(() => {
        for (const x of [a, c]) { x.classList.remove('open'); x.setAttribute('aria-label', 'Verdeckte Karte'); }
        mem.open = []; mem.lock = false;
      }, 800);
    }
  }
  $('#mem-new').addEventListener('click', newMemory);
  newMemory();

  // ---------- Kabelsalat fangen ----------
  const HOLES = 9, GAME_TIME = 30;
  const holes = [];
  const cgrid = $('#catch-grid');
  for (let i = 0; i < HOLES; i++) {
    const h = document.createElement('button');
    h.className = 'catch-hole';
    h.setAttribute('aria-label', 'Loch ' + (i + 1));
    h.addEventListener('pointerdown', e => { e.preventDefault(); hit(i); });
    h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hit(i); } });
    cgrid.appendChild(h);
    holes.push(h);
  }
  let cat = { running: false };
  showBest('#catch-best', getBest('catch'));
  function startCatch() {
    stopCatch();
    cat = { running: true, score: 0, time: GAME_TIME, active: -1, kind: null, timers: [] };
    $('#catch-score').textContent = 0; $('#catch-time').textContent = GAME_TIME; $('#catch-msg').textContent = '';
    $('#catch-start').textContent = 'Neu starten';
    cat.clock = setInterval(() => {
      cat.time--; $('#catch-time').textContent = cat.time;
      if (cat.time <= 0) endCatch();
    }, 1000);
    pop();
  }
  function clearHole() {
    if (cat.active >= 0) { holes[cat.active].replaceChildren(); holes[cat.active].classList.remove('up', 'bad'); }
    cat.active = -1; cat.kind = null;
  }
  function pop() {
    if (!cat.running) return;
    clearHole();
    let i; do { i = rnd(HOLES); } while (i === cat.last);
    cat.last = i; cat.active = i;
    cat.kind = Math.random() < 0.18 ? 'bad' : 'good';
    const h = holes[i];
    if (cat.kind === 'good') {
      const img = document.createElement('img');
      img.src = 'logo-gesicht.png'; img.alt = 'Kabelsalat'; img.draggable = false;
      h.appendChild(img);
    } else {
      h.textContent = '⚡'; h.classList.add('bad');
    }
    h.classList.add('up');
    const stay = Math.max(450, 1100 - cat.score * 25);   // wird schneller, je mehr Punkte
    cat.popTimer = setTimeout(pop, stay);
  }
  function hit(i) {
    if (!cat.running || i !== cat.active) return;
    const h = holes[i];
    if (cat.kind === 'good') { cat.score++; h.classList.add('hit'); }
    else { cat.score = Math.max(0, cat.score - 2); h.classList.add('ouch'); }
    setTimeout(() => h.classList.remove('hit', 'ouch'), 250);
    $('#catch-score').textContent = cat.score;
    clearTimeout(cat.popTimer);
    clearHole();
    cat.popTimer = setTimeout(pop, 250);
  }
  function endCatch() {
    const score = cat.score;
    stopCatch();
    const best = getBest('catch');
    let msg = `⏰ Zeit um! Du hast ${score} Punkte.`;
    if (score > 0 && (best === null || score > best)) { setBest('catch', score); showBest('#catch-best', score); msg += ' Neuer Rekord! 🏆'; }
    $('#catch-msg').textContent = msg;
  }
  function stopCatch() {
    if (!cat.running) return;
    cat.running = false;
    clearInterval(cat.clock); clearTimeout(cat.popTimer);
    clearHole();
    $('#catch-start').textContent = 'Start';
  }
  $('#catch-start').addEventListener('click', startCatch);

  // ---------- Tic-Tac-Toe ----------
  const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const score = { win: 0, lose: 0, draw: 0 };
  let ttt = {};
  const tgrid = $('#ttt-grid');
  const cells = [];
  for (let i = 0; i < 9; i++) {
    const c = document.createElement('button');
    c.className = 'ttt-cell';
    c.setAttribute('aria-label', 'Feld ' + (i + 1));
    c.addEventListener('click', () => playerMove(i));
    tgrid.appendChild(c); cells.push(c);
  }
  const winner = b => {
    for (const [a, c, d] of LINES) if (b[a] && b[a] === b[c] && b[a] === b[d]) return { who: b[a], line: [a, c, d] };
    return b.every(Boolean) ? { who: 'draw' } : null;
  };
  function newTtt() {
    ttt = { board: Array(9).fill(''), turn: 'X', over: false, busy: false };
    cells.forEach(c => { c.textContent = ''; c.classList.remove('win'); c.disabled = false; });
    $('#ttt-msg').textContent = $('#ttt-mode').value === 'two' ? '❌ ist dran' : 'Du bist dran ❌';
  }
  function place(i, who) {
    ttt.board[i] = who;
    cells[i].textContent = who === 'X' ? '❌' : '⭕';
    cells[i].disabled = true;
  }
  function checkEnd() {
    const w = winner(ttt.board);
    if (!w) return false;
    ttt.over = true;
    cells.forEach(c => { c.disabled = true; });
    const two = $('#ttt-mode').value === 'two';
    if (w.who === 'draw') { score.draw++; $('#ttt-msg').textContent = '🤝 Unentschieden!'; }
    else {
      w.line.forEach(i => cells[i].classList.add('win'));
      if (two) $('#ttt-msg').textContent = (w.who === 'X' ? '❌' : '⭕') + ' gewinnt! 🎉';
      else if (w.who === 'X') { score.win++; $('#ttt-msg').textContent = '🎉 Du hast gewonnen!'; }
      else { score.lose++; $('#ttt-msg').textContent = '🤖 Der Computer gewinnt. Nochmal?'; }
    }
    $('#ttt-win').textContent = score.win; $('#ttt-lose').textContent = score.lose; $('#ttt-draw').textContent = score.draw;
    return true;
  }
  function playerMove(i) {
    if (ttt.over || ttt.busy || ttt.board[i]) return;
    const mode = $('#ttt-mode').value;
    if (mode === 'two') {
      place(i, ttt.turn);
      if (checkEnd()) return;
      ttt.turn = ttt.turn === 'X' ? 'O' : 'X';
      $('#ttt-msg').textContent = (ttt.turn === 'X' ? '❌' : '⭕') + ' ist dran';
      return;
    }
    place(i, 'X');
    if (checkEnd()) return;
    ttt.busy = true;
    $('#ttt-msg').textContent = '🤖 Computer überlegt …';
    setTimeout(() => {
      if (ttt.over) return;
      place(computerMove(mode === 'hard'), 'O');
      ttt.busy = false;
      if (!checkEnd()) $('#ttt-msg').textContent = 'Du bist dran ❌';
    }, 450);
  }
  function minimax(b, me) {
    const w = winner(b);
    if (w) return { s: w.who === 'O' ? 10 : w.who === 'X' ? -10 : 0 };
    let best = { s: me === 'O' ? -Infinity : Infinity };
    for (let i = 0; i < 9; i++) if (!b[i]) {
      b[i] = me;
      const r = minimax(b, me === 'O' ? 'X' : 'O');
      b[i] = '';
      const s = r.s - Math.sign(r.s) * 0.1;   // schneller gewinnen, später verlieren
      if (me === 'O' ? s > best.s : s < best.s) best = { s, i };
    }
    return best;
  }
  function computerMove(hard) {
    const b = ttt.board;
    const free = b.map((v, i) => v ? -1 : i).filter(i => i >= 0);
    if (hard) return minimax([...b], 'O').i;
    // leicht: gewinnt, wenn es geht; blockt nur manchmal; sonst zufällig
    for (const who of ['O', 'X']) {
      if (who === 'X' && Math.random() < 0.5) continue;
      for (const i of free) { const t = [...b]; t[i] = who; if (winner(t)?.who === who) return i; }
    }
    return free[rnd(free.length)];
  }
  $('#ttt-new').addEventListener('click', newTtt);
  $('#ttt-mode').addEventListener('change', newTtt);
  newTtt();

  // ---------- Zahlen raten ----------
  let guess = {};
  function newGuess() {
    guess = { secret: rnd(100) + 1, tries: 0, done: false };
    $('#guess-tries').textContent = 0;
    $('#guess-msg').textContent = '🤖 Ich habe mir eine Zahl von 1 bis 100 ausgedacht …';
    $('#guess-history').replaceChildren();
    $('#guess-input').value = ''; $('#guess-input').disabled = false;
    showBest('#guess-best', getBest('guess'));
  }
  $('#guess-form').addEventListener('submit', e => {
    e.preventDefault();
    if (guess.done) return;
    const n = Number($('#guess-input').value);
    if (!Number.isInteger(n) || n < 1 || n > 100) { $('#guess-msg').textContent = '🤖 Bitte eine ganze Zahl von 1 bis 100!'; return; }
    guess.tries++; $('#guess-tries').textContent = guess.tries;
    const chip = document.createElement('span');
    chip.className = 'guess-chip';
    const diff = Math.abs(n - guess.secret);
    if (n === guess.secret) {
      guess.done = true; $('#guess-input').disabled = true;
      chip.classList.add('ok'); chip.textContent = n + ' ✔';
      const best = getBest('guess');
      let msg = `🎉 Richtig! Es war die ${n}. Du hast ${guess.tries} Versuch${guess.tries === 1 ? '' : 'e'} gebraucht.`;
      if (best === null || guess.tries < best) { setBest('guess', guess.tries); showBest('#guess-best', guess.tries); msg += ' Neuer Rekord! 🏆'; }
      $('#guess-msg').textContent = msg;
    } else {
      const dir = n < guess.secret ? 'größer ⬆️' : 'kleiner ⬇️';
      const heat = diff <= 3 ? ' 🔥 Ganz heiß!' : diff <= 10 ? ' Warm!' : diff >= 40 ? ' Eiskalt! 🧊' : '';
      $('#guess-msg').textContent = `🤖 Meine Zahl ist ${dir}${heat}`;
      chip.textContent = n + (n < guess.secret ? ' ⬆' : ' ⬇');
      $('#guess-input').value = ''; $('#guess-input').focus();
    }
    $('#guess-history').appendChild(chip);
  });
  $('#guess-new').addEventListener('click', newGuess);
  newGuess();

  window.stopGames = stopCatch;
})();
