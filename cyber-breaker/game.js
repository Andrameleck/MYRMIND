/* Cyber Breaker front-end: audio, particles, render, input. Needs CyberEngine (engine.js). */
(function () {
  'use strict';
  var E = window.CyberEngine;
  var canvas = document.getElementById('game');
  if (!E || !canvas) { return; }
  var ctx = canvas.getContext('2d');
  var K = E.CONST || {};
  var W = K.W || 800, H = K.H || 600;
  var DURATION = K.DURATION || { multi: 15, pierce: 8, wide: 12, slow: 10 };
  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var game = E.createGame({ seed: (Date.now() & 0x7fffffff) || 1, level: 1 });
  var S = game.state;

  var COL = { bg: '#05060d', cyan: '#00f0ff', mag: '#ff2bd6', yel: '#ffe600', grn: '#39ff14', red: '#ff3355', txt: '#d8fbff' };
  var BONUS = {
    multi:  { c: COL.mag, label: 'MULTI', ch: 'M' },
    pierce: { c: COL.red, label: 'PERCE', ch: 'P' },
    wide:   { c: COL.grn, label: 'LARGE', ch: 'W' },
    slow:   { c: COL.yel, label: 'SLOW',  ch: 'S' }
  };
  var KIND_COL = { N: COL.cyan, R: COL.mag, X: COL.yel, I: '#8a93b8' };

  /* ---------- Audio (synthesised, created after a user gesture) ---------- */
  var actx = null, muted = false, master = null;
  function audioResume() {
    try {
      if (!actx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { return; }
        actx = new AC();
        master = actx.createGain(); master.gain.value = 0.25; master.connect(actx.destination);
      }
      if (actx.state === 'suspended') { actx.resume(); }
    } catch (e) { actx = null; }
  }
  function tone(freq, dur, type, vol, slideTo, delay) {
    if (!actx || muted) { return; }
    try {
      var t = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) { o.frequency.exponentialRampToValueAtTime(slideTo, t + dur); }
      g.gain.setValueAtTime(vol || 0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* silent */ }
  }
  function noise(dur, vol, freq) {
    if (!actx || muted) { return; }
    try {
      var n = Math.max(1, Math.floor(actx.sampleRate * dur));
      var buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) { d[i] = (Math.random() * 2 - 1) * (1 - i / n); }
      var s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
      s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq || 1200; g.gain.value = vol || 0.4;
      s.connect(f); f.connect(g); g.connect(master); s.start();
    } catch (e) { /* silent */ }
  }
  function playSound(ev) {
    switch (ev.type) {
      case 'launch': tone(300, 0.15, 'sawtooth', 0.2, 700); break;
      case 'wallHit': tone(220, 0.05, 'square', 0.15); break;
      case 'paddleHit': tone(160, 0.08, 'triangle', 0.4, 320); break;
      case 'brickHit': tone(520, 0.06, 'square', 0.2); break;
      case 'brickDestroyed': tone(700 + Math.min(ev.multiplier || 1, 10) * 60, 0.1, 'square', 0.25, 1200); break;
      case 'explosion': noise(0.35, 0.6, 900); tone(90, 0.3, 'sawtooth', 0.3, 40); break;
      case 'bonusPickup': tone(500, 0.08, 'sine', 0.3, 900); tone(900, 0.12, 'sine', 0.3, 1400, 0.08); break;
      case 'bonusExpire': tone(400, 0.15, 'sine', 0.2, 200); break;
      case 'lifeLost': tone(300, 0.5, 'sawtooth', 0.35, 60); break;
      case 'levelComplete': [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.15, 'square', 0.25, 0, i * 0.1); }); break;
      case 'gameOver': tone(220, 0.8, 'sawtooth', 0.35, 40); break;
      case 'victory': [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.2, 'triangle', 0.3, 0, i * 0.12); }); break;
    }
  }

  /* ---------- Particles ---------- */
  var parts = [], MAXP = 600, shake = 0, flash = 0;
  function burst(x, y, color, n, speed, life) {
    if (reduced) { n = Math.ceil(n / 4); }
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.6 + Math.random() * 0.4), max: life, c: color, s: 1.5 + Math.random() * 2.5 });
    }
    if (parts.length > MAXP) { parts.splice(0, parts.length - MAXP); }
  }
  function fxEvent(ev) {
    switch (ev.type) {
      case 'brickDestroyed': burst(ev.x, ev.y, KIND_COL[ev.kind] || COL.cyan, 14, 220, 0.6); break;
      case 'brickHit': burst(ev.x, ev.y, COL.txt, 4, 120, 0.3); break;
      case 'explosion': burst(ev.x, ev.y, COL.yel, 40, 380, 0.8); burst(ev.x, ev.y, COL.red, 20, 260, 0.9); if (!reduced) { shake = 0.3; } break;
      case 'paddleHit': burst(ev.x, ev.y, COL.cyan, 6, 160, 0.3); break;
      case 'wallHit': burst(ev.x, ev.y, COL.mag, 3, 100, 0.25); break;
      case 'bonusPickup': burst(S.paddle.x, S.paddle.y, (BONUS[ev.kind] || {}).c || COL.grn, 24, 260, 0.7); break;
      case 'lifeLost': flash = 0.4; if (!reduced) { shake = 0.4; } break;
      case 'levelComplete': case 'victory': for (var i = 0; i < 6; i++) { burst(Math.random() * W, Math.random() * H * 0.6, [COL.cyan, COL.mag, COL.yel, COL.grn][i % 4], 25, 300, 1); } break;
    }
  }
  function updateParts(dt) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 180 * dt; p.vx *= 0.99;
    }
    if (shake > 0) { shake = Math.max(0, shake - dt); }
    if (flash > 0) { flash = Math.max(0, flash - dt); }
  }

  function handle(events) {
    if (!events) { return; }
    for (var i = 0; i < events.length; i++) { playSound(events[i]); fxEvent(events[i]); }
  }

  /* ---------- Input ---------- */
  var keys = { left: false, right: false };
  function toLogicalX(clientX) {
    var r = canvas.getBoundingClientRect();
    return (clientX - r.left) * (W / r.width);
  }
  canvas.addEventListener('mousemove', function (e) { game.setPaddleTarget(toLogicalX(e.clientX)); });
  canvas.addEventListener('mousedown', function (e) { e.preventDefault(); audioResume(); action(); });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('touchmove', function (e) { if (e.touches[0]) { game.setPaddleTarget(toLogicalX(e.touches[0].clientX)); } e.preventDefault(); }, { passive: false });
  canvas.addEventListener('touchstart', function (e) { audioResume(); if (e.touches[0]) { game.setPaddleTarget(toLogicalX(e.touches[0].clientX)); } action(); e.preventDefault(); }, { passive: false });

  function action() {
    switch (S.phase) {
      case 'ready': handle(game.launch() ? game.drainEvents() : []); break;
      case 'paused': game.resume(); handle(game.drainEvents()); break;
      case 'levelComplete': game.nextLevel(); handle(game.drainEvents()); break;
      case 'gameOver': case 'victory': game.restart(1); handle(game.drainEvents()); break;
    }
  }
  function togglePause() { if (S.phase === 'playing' || S.phase === 'ready' || S.phase === 'paused') { game.togglePause(); handle(game.drainEvents()); } }

  window.addEventListener('keydown', function (e) {
    audioResume();
    var k = e.key, used = true;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; }
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; }
    else if (k === ' ' || k === 'Spacebar' || k === 'ArrowUp' || k === 'Enter') { if (!e.repeat) { action(); } }
    else if (k === 'p' || k === 'P' || k === 'Escape') { if (!e.repeat) { togglePause(); } }
    else if (k === 'm' || k === 'M') { muted = !muted; }
    else if (k === 'r' || k === 'R') { game.restart(1); handle(game.drainEvents()); }
    else if (k >= '1' && k <= '5') { game.restart(Number(k)); handle(game.drainEvents()); }
    else { used = false; }
    if (used) { e.preventDefault(); game.setKeys(keys); }
  });
  window.addEventListener('keyup', function (e) {
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = false; }
    if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = false; }
    game.setKeys(keys);
  });
  function autoPause() { keys.left = keys.right = false; game.setKeys(keys); if (S.phase === 'playing') { game.pause(); handle(game.drainEvents()); } }
  window.addEventListener('blur', autoPause);
  document.addEventListener('visibilitychange', function () { if (document.hidden) { autoPause(); } });

  /* ---------- Rendering ---------- */
  function glow(color, blur) { ctx.shadowColor = color; ctx.shadowBlur = reduced ? Math.min(blur, 6) : blur; }
  function noGlow() { ctx.shadowBlur = 0; }
  function text(str, x, y, size, color, align) {
    ctx.font = 'bold ' + size + 'px "Courier New", monospace'; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color; ctx.fillText(str, x, y);
  }
  function rrect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  var gridPhase = 0;
  function drawBackground(t) {
    ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(0,240,255,0.07)'; ctx.lineWidth = 1; ctx.beginPath();
    var off = reduced ? 0 : (t * 10) % 40;
    for (var x = 0; x <= W; x += 40) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
    for (var y = off; y <= H; y += 40) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
    ctx.stroke();
  }
  function drawBrick(b, t) {
    var c = KIND_COL[b.kind] || COL.cyan;
    var x = b.x, y = b.y, w = b.w, h = b.h;
    if (b.kind === 'I') {
      glow('#8a93b8', 6); ctx.fillStyle = '#1a1e33'; rrect(x, y, w, h, 3); ctx.fill();
      noGlow(); ctx.strokeStyle = c; ctx.lineWidth = 2; rrect(x + 1, y + 1, w - 2, h - 2, 3); ctx.stroke();
      ctx.save(); rrect(x, y, w, h, 3); ctx.clip(); ctx.strokeStyle = 'rgba(138,147,184,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath();
      for (var i = -h; i < w; i += 9) { ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h, y); }
      ctx.stroke(); ctx.restore(); return;
    }
    var pulse = b.kind === 'X' ? 0.55 + 0.45 * Math.sin(t * 6 + b.id) : 1;
    var dmg = b.maxHp > 1 ? b.hp / b.maxHp : 1;
    glow(c, 10 * pulse);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; rrect(x, y, w, h, 3); ctx.fill();
    ctx.globalAlpha = 0.35 + 0.65 * dmg * pulse; ctx.fillStyle = c; rrect(x + 2, y + 2, w - 4, h - 4, 2); ctx.fill();
    ctx.globalAlpha = 1; noGlow();
    ctx.strokeStyle = c; ctx.lineWidth = 2; rrect(x + 1, y + 1, w - 2, h - 2, 3); ctx.stroke();
    if (b.kind === 'R') { text(String(b.hp), x + w / 2, y + h / 2 + 1, 14, '#fff', 'center'); }
    if (b.kind === 'X') { text('✸', x + w / 2, y + h / 2 + 1, 14, '#fff', 'center'); }
  }
  function drawPaddle() {
    var p = S.paddle, wide = S.bonuses.wide > 0;
    glow(wide ? COL.grn : COL.cyan, 16);
    ctx.fillStyle = '#0a1a22'; rrect(p.x - p.w / 2, p.y, p.w, p.h, 6); ctx.fill();
    noGlow(); ctx.strokeStyle = wide ? COL.grn : COL.cyan; ctx.lineWidth = 2.5; rrect(p.x - p.w / 2 + 1, p.y + 1, p.w - 2, p.h - 2, 6); ctx.stroke();
    ctx.fillStyle = COL.mag; ctx.fillRect(p.x - p.w / 2 + 10, p.y + p.h / 2 - 1, p.w - 20, 2);
  }
  var trails = {};
  function drawBalls() {
    var col = S.bonuses.pierce > 0 ? COL.red : (S.bonuses.slow > 0 ? COL.yel : '#ffffff');
    for (var i = 0; i < S.balls.length; i++) {
      var b = S.balls[i], tr = trails[b.id] || (trails[b.id] = []);
      tr.push({ x: b.x, y: b.y }); if (tr.length > 10) { tr.shift(); }
      if (!reduced) {
        for (var j = 0; j < tr.length; j++) {
          ctx.globalAlpha = j / tr.length * 0.35; ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(tr[j].x, tr[j].y, b.r * (0.4 + 0.6 * j / tr.length), 0, 6.2832); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      glow(col, 18); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.2832); ctx.fill(); noGlow();
    }
    for (var id in trails) { var alive = false; for (var k = 0; k < S.balls.length; k++) { if (String(S.balls[k].id) === id) { alive = true; } } if (!alive) { delete trails[id]; } }
  }
  function drawDrops() {
    for (var i = 0; i < S.drops.length; i++) {
      var d = S.drops[i], B = BONUS[d.kind] || BONUS.multi;
      glow(B.c, 14); ctx.fillStyle = 'rgba(0,0,0,0.7)'; rrect(d.x - d.w / 2, d.y - d.h / 2, d.w, d.h, 4); ctx.fill();
      noGlow(); ctx.strokeStyle = B.c; ctx.lineWidth = 2; rrect(d.x - d.w / 2, d.y - d.h / 2, d.w, d.h, 4); ctx.stroke();
      text(B.ch, d.x, d.y + 1, 13, B.c, 'center');
    }
  }
  function drawParts() {
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i]; ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.c;
      ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    ctx.globalAlpha = 1;
  }
  function drawHUD() {
    ctx.fillStyle = 'rgba(5,6,13,0.8)'; ctx.fillRect(0, 0, W, 34);
    ctx.strokeStyle = 'rgba(0,240,255,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 34.5); ctx.lineTo(W, 34.5); ctx.stroke();
    glow(COL.cyan, 6);
    text('SCORE ' + S.score, 14, 18, 16, COL.cyan);
    text('NIVEAU ' + S.level + '/' + (S.levelCount || 5), 250, 18, 16, COL.txt);
    var m = S.multiplier;
    text('x' + m, 430, 18, 18 + Math.min(m, 10), m > 1 ? COL.yel : COL.txt);
    noGlow();
    for (var i = 0; i < 3 || i < S.lives; i++) {
      var lx = W - 26 - i * 24; ctx.globalAlpha = i < S.lives ? 1 : 0.2;
      glow(COL.mag, 8); ctx.fillStyle = COL.mag; ctx.beginPath(); ctx.arc(lx, 18, 7, 0, 6.2832); ctx.fill(); noGlow();
    }
    ctx.globalAlpha = 1;
    // bonus bars
    var y = 44, x = 14;
    ['multi', 'pierce', 'wide', 'slow'].forEach(function (k) {
      var rem = S.bonuses[k]; if (!(rem > 0)) { return; }
      var B = BONUS[k], frac = Math.max(0, Math.min(1, rem / DURATION[k]));
      ctx.strokeStyle = B.c; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.5, y + 0.5, 110, 12);
      ctx.globalAlpha = 0.45; glow(B.c, 8); ctx.fillStyle = B.c; ctx.fillRect(x + 2, y + 2, 107 * frac, 9); noGlow(); ctx.globalAlpha = 1;
      text(B.label + ' ' + rem.toFixed(1) + 's', x + 4, y + 7, 10, '#fff', 'left');
      x += 120;
    });
  }
  function overlay(title, sub, color) {
    ctx.fillStyle = 'rgba(5,6,13,0.72)'; ctx.fillRect(0, 150, W, 200);
    glow(color, 20); text(title, W / 2, 215, 44, color, 'center'); noGlow();
    text(sub, W / 2, 275, 18, COL.txt, 'center');
    if (S.phase === 'levelComplete' || S.phase === 'gameOver' || S.phase === 'victory') { text('Score : ' + S.score, W / 2, 310, 18, COL.yel, 'center'); }
  }
  function drawOverlay() {
    switch (S.phase) {
      case 'ready': text('Clic / Espace pour lancer', W / 2, 470, 20, COL.cyan, 'center'); break;
      case 'paused': overlay('PAUSE', 'Clic, Espace ou P pour reprendre', COL.cyan); break;
      case 'levelComplete': overlay('NIVEAU TERMINÉ', 'Clic ou Espace : niveau suivant', COL.grn); break;
      case 'gameOver': overlay('GAME OVER', 'Clic ou Espace : nouvelle partie', COL.red); break;
      case 'victory': overlay('VICTOIRE', 'Clic ou Espace : nouvelle partie', COL.yel); break;
    }
    if (muted) { text('MUET', W - 14, H - 14, 12, COL.txt, 'right'); }
  }
  function draw(t) {
    ctx.save();
    if (shake > 0) { var m = shake * 14; ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m); }
    drawBackground(t);
    for (var i = 0; i < S.bricks.length; i++) { if (S.bricks[i].alive) { drawBrick(S.bricks[i], t); } }
    drawDrops(); drawPaddle(); drawBalls(); drawParts();
    if (flash > 0) { ctx.fillStyle = 'rgba(255,51,85,' + (flash * 0.5) + ')'; ctx.fillRect(0, 0, W, H); }
    drawHUD(); drawOverlay();
    ctx.restore();
  }

  /* ---------- Loop ---------- */
  var last = 0;
  function frame(now) {
    var dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    if (dt > 0) { handle(game.update(dt)); updateParts(dt); }
    draw(now / 1000);
    window.requestAnimationFrame(frame);
  }
  handle(game.drainEvents());
  window.requestAnimationFrame(frame);
  window.__cyber = { game: game, state: S }; // debug/inspection hook for browser checks
})();
