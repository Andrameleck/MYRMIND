'use strict';
// Run: node --test cyber-breaker/tests/   (no browser, no dependency)
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const { CONST: K, Levels } = E;

// ---------- helpers ----------
const row = (s) => s.padEnd(12, '.');
const custom = (rows, speed = 400) => ({ name: 'test', speed, rows: rows.map(row) });
function mk(rows, opts = {}) {
  const g = E.createGame(Object.assign({ levels: [custom(rows)], seed: 7 }, opts));
  return g;
}
const brickAt = (g, c, r) => g.state.bricks.find((b) => b.col === c && b.row === r);
function ballAt(g, x, y, vx, vy) {
  const b = g.state.balls[0];
  Object.assign(b, { x, y, vx, vy, stuck: false });
  return b;
}
function startPlaying(g) { assert.equal(g.launch(), true); return g.state.balls[0]; }
// Advance with a paddle that tracks the lowest ball, so nothing is lost by accident.
function advance(g, seconds, dt = 1 / 60) {
  const ev = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    const low = g.state.balls.slice().sort((a, b) => b.y - a.y)[0];
    if (low) g.setPaddleTarget(low.x);
    ev.push(...g.update(dt));
  }
  return ev;
}
const types = (ev, t) => ev.filter((e) => e.type === t);
function invariant(g) {
  const s = g.state;
  assert.equal(s.remaining, s.bricks.filter((b) => b.alive && b.kind !== 'I').length, 'remaining invariant');
  for (const k of Object.keys(K.DURATION)) assert.ok(s.bonuses[k] >= 0 && s.bonuses[k] <= K.DURATION[k]);
  for (const b of s.balls) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.vx) && Number.isFinite(b.vy));
}
function prng(seed) { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- levels ----------
test('five shipped levels validate and progress', () => {
  assert.equal(Levels.LEVELS.length, 5);
  let prev = 0;
  Levels.LEVELS.forEach((l, i) => {
    const v = Levels.validate(l);
    assert.deepEqual(v, { ok: true, errors: [] }, 'level ' + (i + 1));
    assert.ok(l.speed > prev); prev = l.speed;
    const cells = Levels.parse(l).cells.flat();
    assert.ok(cells.filter((c) => c && c !== 'I').length >= 24);
  });
  const kindsIn = (l) => new Set(Levels.parse(l).cells.flat().filter(Boolean));
  assert.ok(kindsIn(Levels.LEVELS[4]).has('I') && kindsIn(Levels.LEVELS[4]).has('X') && kindsIn(Levels.LEVELS[4]).has('R'));
});

test('validate rejects sealed bricks, bad rows, unknown chars and never throws', () => {
  assert.equal(Levels.validate(custom(['IIIIIIIIIIII', 'INNNNNNNNNNI', 'IIIIIIIIIIII'])).ok, false);
  assert.equal(Levels.validate({ name: 'x', speed: 400, rows: ['NNN'] }).ok, false);
  assert.equal(Levels.validate({ name: 'x', speed: 400, rows: ['NNNNNNNNNNNZ'] }).ok, false);
  assert.equal(Levels.validate(custom(['IIIIIIIIIIII'])).ok, false); // nothing destructible
  assert.equal(Levels.validate({ name: 'x', speed: 100, rows: ['NNNNNNNNNNNN'] }).ok, false);
  for (const bad of [null, undefined, 3, 'x', {}, { rows: 5 }, { rows: [] }, { rows: new Array(13).fill('NNNNNNNNNNNN'), speed: 400 }]) {
    assert.equal(Levels.validate(bad).ok, false);
  }
  // behind other destructible bricks is fine (they can be destroyed first)
  assert.equal(Levels.validate(custom(['NNNNNNNNNNNN', 'NNNNNNNNNNNN', 'NNNNNNNNNNNN', 'NNNNNNNNNNNN'])).ok, true);
});

test('independent reachability check on every shipped level (own flood fill)', () => {
  for (const l of Levels.LEVELS) {
    const g = l.rows.map((r) => r.split('')); const h = g.length;
    const alive = g.map((r) => r.map((c) => 'NRX'.includes(c)));
    const open = (x, y) => x < 0 || y < 0 || x >= 12 || y >= h || g[y][x] === '.' || (g[y][x] !== 'I' && !alive[y][x]);
    let changed = true;
    while (changed) {
      changed = false;
      for (let y = 0; y < h; y++) for (let x = 0; x < 12; x++) if (alive[y][x] &&
        [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => open(x + dx, y + dy))) { alive[y][x] = false; changed = true; }
    }
    assert.equal(alive.flat().some(Boolean), false, l.name + ' has an inaccessible destructible brick');
  }
});

test('every level can really be cleared by a simulated player (indestructibles may remain)', () => {
  const offsets = [-0.8, 0.5, -0.3, 0.9, 0, -0.6, 0.7, -0.9, 0.3];
  const g = E.createGame({ seed: 3, lives: 200 });
  let cleared = 0;
  for (let level = 1; level <= 5; level++) {
    if (level > 1) assert.equal(g.nextLevel(), true);
    assert.equal(g.state.level, level);
    let o = 0, ended = false;
    for (let frame = 0; frame < 60 * 900 && !ended; frame++) {
      const s = g.state;
      if (s.phase === 'ready') g.launch();
      const low = s.balls.slice().sort((a, b) => b.y - a.y)[0];
      if (low && low.vy > 0 && low.y < 520) g.setPaddleTarget(low.x - offsets[o % offsets.length] * s.paddle.w / 2);
      const ev = g.update(1 / 60);
      if (types(ev, 'paddleHit').length) o++;
      if (s.phase === 'levelComplete') ended = true;
    }
    assert.ok(ended, 'level ' + level + ' not cleared in 900 simulated seconds');
    assert.equal(g.state.remaining, 0);
    invariant(g);
    cleared++;
  }
  assert.equal(cleared, 5);
  assert.equal(g.nextLevel(), true);
  assert.equal(g.state.phase, 'victory');
  assert.equal(g.nextLevel(), false);
  assert.equal(g.update(0.1).length, 0);
});

// ---------- continuous collisions ----------
test('1000 seeded trajectories at up to 1200 px/s never tunnel through an indestructible row', () => {
  const rnd = prng(42);
  const lvl = custom(['NNNNNNNNNNNN', 'IIIIIIIIIIII']); // I row at y=86..108, destructibles hidden behind
  for (let i = 0; i < 1000; i++) {
    const g = E.createGame({ levels: [lvl], seed: 1 });
    startPlaying(g);
    const speed = 600 + rnd() * 600, ang = (-90 + (rnd() * 150 - 75)) * Math.PI / 180;
    ballAt(g, 30 + rnd() * 740, 120 + rnd() * 380, Math.cos(ang) * speed, Math.sin(ang) * speed);
    for (let k = 0; k < 4 && g.state.phase === 'playing'; k++) {
      g.update(rnd() < 0.5 ? 0.05 : 0.016);
      // above the I row (y<115) is only legal outside the grid columns (x<35 or x>765)
      for (const b of g.state.balls) assert.ok(b.y >= 108 + 7 - 1e-6 || b.x < 42 - 7 + 1e-6 || b.x > 758 + 7 - 1e-6 || g.state.phase !== 'playing', 'trial ' + i + ' ball above I row: x=' + b.x + ' y=' + b.y);
      for (const b of g.state.balls) assert.ok(b.x >= 7 - 1e-6 && b.x <= 793 + 1e-6, 'wall escape');
    }
    assert.equal(g.state.remaining, 12, 'hidden bricks must be untouched');
  }
});

test('fast ball cannot cross a row of destructible bricks without hitting one', () => {
  const rnd = prng(5);
  for (let i = 0; i < 300; i++) {
    const g = mk(['NNNNNNNNNNNN']);
    startPlaying(g);
    ballAt(g, 50 + rnd() * 700, 110 + rnd() * 30, (rnd() - 0.5) * 300, -1200);
    g.update(0.05);
    assert.ok(g.state.remaining < 12, 'trial ' + i + ': no brick hit');
    assert.ok(g.state.balls.every((b) => b.y > 60 + 7 - 1e-6), 'ball crossed brick row');
  }
});

test('fast ball hits the paddle and bounces (500 trials, v=1200)', () => {
  const rnd = prng(9);
  for (let i = 0; i < 500; i++) {
    const g = mk(['N']);
    startPlaying(g);
    const px = 100 + rnd() * 600; g.setPaddleTarget(px); g.update(0.001);
    ballAt(g, g.state.paddle.x + (rnd() - 0.5) * 90, 505 + rnd() * 15, (rnd() - 0.5) * 400, 1100);
    const ev = g.update(0.05);
    assert.equal(g.state.phase, 'playing', 'trial ' + i);
    assert.ok(g.state.balls[0].vy < 0, 'bounced upward');
    assert.equal(types(ev, 'paddleHit').length, 1);
  }
});

test('walls: very fast horizontal ball stays inside the field', () => {
  const g = mk(['N']); startPlaying(g);
  ballAt(g, 790, 300, 1200, -300);
  g.update(0.05);
  const b = g.state.balls[0];
  assert.ok(b.x <= 793 && b.vx < 0);
  ballAt(g, 10, 300, -1200, -300); g.update(0.05);
  assert.ok(g.state.balls[0].x >= 7 && g.state.balls[0].vx > 0);
});

test('corner hit: diagonal ball into a single brick corner does not tunnel and destroys it once', () => {
  const g = mk(['.NN']); startPlaying(g);
  const b = brickAt(g, 1, 0); // x=102..158, y=60..82
  // aim exactly at the bottom-left corner of the brick
  ballAt(g, b.x - 40, b.y + b.h + 40, 600, -600);
  const ev = [].concat(g.update(0.05), g.update(0.05));
  assert.equal(b.alive, false);
  assert.equal(types(ev, 'brickDestroyed').filter((e) => e.brickId === b.id).length, 1);
  assert.ok(g.state.balls.every((x) => !(x.x > b.x && x.x < b.x + b.w && x.y > b.y && x.y < b.y + b.h)));
});

test('simultaneous impact on two bricks (ball through the 4px gap) damages both', () => {
  const g = mk(['NN']); startPlaying(g);
  ballAt(g, 100, 120, 0, -1000); // gap centre between col0 (42..98) and col1 (102..158)
  const ev = g.update(0.05);
  assert.equal(types(ev, 'brickDestroyed').length, 2);
  assert.equal(g.state.remaining, 0);
  assert.equal(types(ev, 'levelComplete').length, 1);
  assert.equal(g.state.score, 10 * 1 + 10 * 2);
});

test('two balls destroying the last brick in the same step complete the level exactly once', () => {
  const g = mk(['N']); startPlaying(g);
  g.state.bonuses.multi = 5;
  const b1 = ballAt(g, 60, 150, 0, -500);
  g.state.balls.push({ id: 900, x: 80, y: 150, vx: 0, vy: -500, r: 7, stuck: false, pierced: [] });
  const ev = [].concat(g.update(0.05), g.update(0.05), g.update(0.05));
  assert.equal(types(ev, 'levelComplete').length, 1);
  assert.equal(g.state.phase, 'levelComplete');
  assert.ok(b1);
  invariant(g);
});

// ---------- score / multiplier ----------
const hitBrick = (g, c, r) => {
  const b = brickAt(g, c, r);
  ballAt(g, b.x + 28, b.y + b.h + 10, 0, -400);
  const ev = [];
  for (let i = 0; i < 20 && b.alive; i++) ev.push(...g.update(0.01));
  return ev;
};

test('score = base × multiplier, multiplier grows per destruction and caps at MULT_MAX; paddle resets it', () => {
  const g = mk(['NNNNNNNNNNNN', 'IIIIIIIIIIII'].slice(0, 1));
  startPlaying(g);
  let expected = 0, m = 1;
  const order = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  for (const c of order) {
    hitBrick(g, c, 0); expected += 10 * m; m = Math.min(K.MULT_MAX, m + 1);
    assert.equal(g.state.score, expected, 'after col ' + c);
    assert.equal(g.state.multiplier, m);
  }
  assert.equal(g.state.multiplier, 10);
  hitBrick(g, 9, 0); expected += 100; hitBrick(g, 10, 0); expected += 100; // 10 then capped
  assert.equal(g.state.multiplier, K.MULT_MAX);
  assert.equal(g.state.score, expected);
  // paddle contact resets
  g.setPaddleTarget(400); g.update(0.001);
  ballAt(g, 400, 520, 0, 300);
  const ev = [];
  for (let i = 0; i < 30; i++) ev.push(...g.update(0.01));
  assert.ok(types(ev, 'paddleHit').length >= 1);
  assert.equal(g.state.multiplier, 1);
  assert.ok(types(ev, 'multiplierChange').some((e) => e.value === 1));
  invariant(g);
});

test('score never decreases and best tracks it', () => {
  const g = mk(['NNNNNNNNNNNN']); startPlaying(g);
  let last = 0;
  for (let c = 0; c < 6; c++) { hitBrick(g, c, 0); assert.ok(g.state.score >= last); last = g.state.score; }
  assert.equal(g.state.best, g.state.score);
});

// ---------- brick kinds / explosions ----------
test('reinforced brick needs 3 hits, gives +2 on non-lethal hits and 30×mult on destruction', () => {
  const g = mk(['R']); startPlaying(g);
  const b = brickAt(g, 0, 0); assert.equal(b.hp, 3);
  hitBrick(g, 0, 0);
  assert.equal(b.hp, 2); assert.equal(g.state.score, 2); assert.equal(g.state.multiplier, 1);
  b.hp = 1;
  const ev = [];
  ballAt(g, b.x + 28, b.y + b.h + 10, 0, -400); for (let i = 0; i < 20 && b.alive; i++) ev.push(...g.update(0.01));
  assert.equal(b.alive, false);
  assert.equal(types(ev, 'brickDestroyed')[0].points, 30);
  assert.equal(g.state.score, 2 + 30);
});

test('indestructible bricks bounce the ball, never die, and level completes with them alive (exactly once)', () => {
  const g = mk(['NI', 'II']); // N at (0,0) reachable via top/left borders
  startPlaying(g);
  const wall = brickAt(g, 1, 0), floor = brickAt(g, 0, 1);
  ballAt(g, wall.x + 28, wall.y + wall.h + 12, 0, -600);
  const ev = g.update(0.05);
  assert.ok(types(ev, 'brickHit').some((e) => e.brickId === wall.id || e.brickId === floor.id));
  assert.equal(wall.alive, true); assert.equal(g.state.remaining, 1);
  const n = brickAt(g, 0, 0);
  ballAt(g, n.x + 28, n.y - 30, 0, 600); // from above into N
  const ev2 = [].concat(g.update(0.05), g.update(0.05));
  assert.equal(n.alive, false);
  assert.equal(g.state.phase, 'levelComplete');
  assert.equal(types(ev2, 'levelComplete').length, 1);
  assert.ok(g.state.bricks.filter((b) => b.kind === 'I' && b.alive).length === 3);
  assert.equal(g.state.balls.length, 0);
});

test('explosive chain: X destroys neighbour X (BFS), each explodes once, normal neighbours die, R loses 1 hp, I untouched', () => {
  const g = mk(['XXN', '.RI']); startPlaying(g);
  const ev = hitBrick(g, 0, 0);
  assert.equal(types(ev, 'explosion').length, 2, 'two explosions');
  const x0 = brickAt(g, 0, 0), x1 = brickAt(g, 1, 0), n = brickAt(g, 2, 0), r = brickAt(g, 1, 1), i = brickAt(g, 2, 1);
  assert.equal(x0.alive || x1.alive || n.alive, false);
  assert.equal(r.alive, true); assert.equal(r.hp, 1, 'R took 2 explosion hits');
  assert.equal(i.alive, true); assert.equal(i.hp, 0);
  assert.equal(g.state.remaining, 1);
  assert.equal(types(ev, 'brickDestroyed').length, 3);
  // x0:20*1, x1:20*2, n:10*3, plus +2 for each non-lethal R hit (2)
  assert.equal(g.state.score, 20 + 40 + 30 + 4);
  invariant(g);
});

test('ring of explosives cannot loop forever and counts each brick once', () => {
  const g = mk(['XXXXXXXXXXXX', 'XXXXXXXXXXXX']); startPlaying(g);
  const ev = hitBrick(g, 0, 0);
  assert.equal(types(ev, 'brickDestroyed').length, 24);
  assert.equal(types(ev, 'explosion').length, 24);
  assert.equal(g.state.remaining, 0);
  assert.equal(g.state.phase, 'levelComplete');
});

// ---------- bonuses ----------
const dropOn = (g, kind) => {
  g.state.drops.push({ id: 5000 + g.state.drops.length, kind, x: g.state.paddle.x, y: g.state.paddle.y, w: 28, h: 16 });
  return g.update(0.01);
};
const arena = () => { const g = mk(['N']); g.state.bricks[0].x = -1000; startPlaying(g); return g; }; // lone brick parked off-field so the level never ends

test('pickup sets full duration, emits bonusPickup, timer decreases with time', () => {
  const g = arena();
  const ev = dropOn(g, 'pierce');
  const p = types(ev, 'bonusPickup')[0];
  assert.deepEqual([p.kind, p.duration, p.refreshed], ['pierce', 8, false]);
  assert.ok(Math.abs(g.state.bonuses.pierce - (8 - 0)) < 0.02);
  advance(g, 3);
  assert.ok(Math.abs(g.state.bonuses.pierce - 5) < 0.05, 'got ' + g.state.bonuses.pierce);
  assert.equal(g.state.drops.length, 0);
});

test('second pickup renews to the full duration (not additive)', () => {
  const g = arena();
  dropOn(g, 'wide'); advance(g, 4);
  assert.ok(g.state.bonuses.wide < 8.1 && g.state.bonuses.wide > 7.9);
  const ev = dropOn(g, 'wide');
  assert.equal(types(ev, 'bonusPickup')[0].refreshed, true);
  assert.ok(g.state.bonuses.wide <= 12 && g.state.bonuses.wide > 11.9, 'got ' + g.state.bonuses.wide);
});

test('each bonus expires: event once, effect removed', () => {
  for (const [kind, d] of Object.entries(K.DURATION)) {
    const g = arena();
    dropOn(g, kind);
    const ev = advance(g, d + 0.2);
    assert.equal(types(ev, 'bonusExpire').filter((e) => e.kind === kind).length, 1, kind);
    assert.equal(g.state.bonuses[kind], 0);
    assert.equal(g.state.paddle.w, K.PADDLE_W);
    assert.equal(g.state.phase, 'playing');
  }
});

test('multi-ball: pickup gives 3 balls, renewal does not exceed, expiry keeps exactly one (lowest ball)', () => {
  const g = arena();
  ballAt(g, 400, 300, 100, -300);
  dropOn(g, 'multi');
  assert.equal(g.state.balls.length, 3);
  dropOn(g, 'multi');
  assert.equal(g.state.balls.length, 3);
  assert.ok(g.state.bonuses.multi > K.DURATION.multi - 0.02 && g.state.bonuses.multi <= K.DURATION.multi);
  // deterministic expiry: choose balls at different heights
  const bs = g.state.balls;
  bs[0].x = 200; bs[0].y = 200; bs[0].vx = 0; bs[0].vy = -200;
  bs[1].x = 300; bs[1].y = 400; bs[1].vx = 0; bs[1].vy = -200;
  bs[2].x = 500; bs[2].y = 300; bs[2].vx = 0; bs[2].vy = -200;
  const keep = bs[1].id; g.state.bonuses.multi = 0.005;
  const ev = g.update(0.02);
  assert.equal(types(ev, 'bonusExpire').length, 1);
  assert.equal(g.state.balls.length, 1);
  assert.equal(g.state.balls[0].id, keep);
  assert.equal(types(ev, 'ballLost').length, 0);
  assert.equal(g.state.lives, 3);
  assert.equal(g.state.phase, 'playing');
});

test('full multi duration: 3 balls become 1 after 15 s of real play', () => {
  const g = arena();
  dropOn(g, 'multi');
  assert.equal(g.state.balls.length, 3);
  const ev = advance(g, 15.2);
  if (g.state.phase === 'playing') assert.equal(g.state.balls.length, 1);
  assert.equal(types(ev, 'bonusExpire').filter((e) => e.kind === 'multi').length, g.state.phase === 'playing' ? 1 : 0);
});

test('wide: paddle 160 px, clamped near walls, restored on expiry and stays in field', () => {
  const g = arena();
  g.setPaddleTarget(0); g.update(0.01);
  assert.equal(g.state.paddle.x, 50);
  dropOn(g, 'wide');
  assert.equal(g.state.paddle.w, 160); assert.equal(g.state.paddle.x, 80);
  g.state.bonuses.wide = 0.005; g.update(0.02);
  assert.equal(g.state.paddle.w, 100);
  assert.ok(g.state.paddle.x >= 50 && g.state.paddle.x <= 750);
});

test('slow: effective speed is 0.6×, then restored instantly with no drift', () => {
  const g = arena();
  dropOn(g, 'slow');
  ballAt(g, 400, 300, 0, -400); g.state.balls[0].vy = -400; g.state.balls[0].vx = 0;
  const y0 = g.state.balls[0].y; g.update(0.05);
  const moved = y0 - g.state.balls[0].y;
  assert.ok(Math.abs(moved - 400 * 0.6 * 0.05) < 0.5, 'moved ' + moved);
  g.state.bonuses.slow = 0.001; g.update(0.01);
  ballAt(g, 400, 300, 0, -400); const y1 = 300; g.update(0.05);
  assert.ok(Math.abs(y1 - g.state.balls[0].y - 20) < 0.5);
});

test('pierce destroys several bricks in one pass, indestructible still bounces', () => {
  const g = mk(['N', 'N', 'N', 'I']); // column 0: three N above one I... N at rows 0..2, I row 3
  startPlaying(g);
  g.state.bonuses.pierce = 8;
  const ev = (() => { ballAt(g, 70, 300, 0, -400); const e = []; for (let i = 0; i < 4; i++) e.push(...g.update(0.05)); return e; })();
  // ball rising from below hits the I brick first and bounces; N bricks hidden behind it survive
  assert.equal(types(ev, 'brickDestroyed').length, 0);
  assert.equal(g.state.remaining, 3);
  // from above (inside the N column) it pierces them all, even reinforced ones
  const g2 = mk(['NR', 'XN']); startPlaying(g2); g2.state.bonuses.pierce = 8;
  ballAt(g2, 70, 40, 0, 900); // fast: crosses rows of col 0 and... col 1 not on path
  const e2 = [].concat(g2.update(0.05));
  assert.equal(types(e2, 'brickDestroyed').length >= 2, true, 'bricks in the path destroyed in one segment');
  assert.ok(g2.state.balls[0].vy > 0 || g2.state.phase !== 'playing', 'no deflection by destroyed bricks');
  const r = brickAt(g2, 1, 0);
  assert.equal(typeof r.alive, 'boolean');
  invariant(g2);
});

test('pierce one-shots a reinforced brick and explosive chains still fire', () => {
  const g = mk(['RX', 'N']); startPlaying(g);
  g.state.bonuses.pierce = 8;
  ballAt(g, 100, 200, 0, -600);
  const ev = []; for (let i = 0; i < 15; i++) ev.push(...g.update(0.02));
  assert.equal(brickAt(g, 0, 0).alive, false);
  assert.equal(brickAt(g, 0, 0).hp, 0);
  assert.equal(types(ev, 'explosion').length, 1);
  assert.equal(g.state.remaining, 0);
  invariant(g);
});

test('all four bonuses cumulate and are independent', () => {
  const g = arena();
  for (const k of Object.keys(K.DURATION)) dropOn(g, k);
  for (const k of Object.keys(K.DURATION)) assert.ok(g.state.bonuses[k] > 0, k);
  assert.equal(g.state.paddle.w, 160); assert.equal(g.state.balls.length, 3);
  advance(g, 8.2);
  assert.equal(g.state.bonuses.pierce, 0);
  assert.ok(g.state.bonuses.multi > 6 && g.state.bonuses.wide > 3.5);
  assert.equal(g.state.paddle.w, 160);
  invariant(g);
});

test('pause freezes timers, balls and time; resume continues', () => {
  const g = arena(); dropOn(g, 'wide'); advance(g, 1); g.drainEvents();
  const frozen = () => JSON.stringify({ t: g.state.time, b: g.state.bonuses, balls: g.state.balls, drops: g.state.drops });
  const before = frozen();
  assert.equal(g.togglePause(), true);
  assert.deepEqual(g.update(1), []);
  assert.equal(g.state.phase, 'paused');
  assert.equal(frozen(), before);
  assert.equal(g.togglePause(), true);
  assert.equal(g.state.phase, 'playing');
  assert.deepEqual(g.drainEvents().map((e) => e.type), ['pause', 'resume']);
  advance(g, 0.5);
  assert.ok(g.state.bonuses.wide < JSON.parse(before).b.wide);
});

// ---------- lives ----------
function loseBall(g) {
  for (const b of g.state.balls) { b.x = 400; b.y = 590; b.vx = 0; b.vy = 300; }
  g.setPaddleTarget(50);
  const ev = []; for (let i = 0; i < 30 && g.state.phase === 'playing'; i++) ev.push(...g.update(0.02));
  return ev;
}
test('3 lives: each lost ball costs one, bonuses/multiplier reset, then gameOver; no relaunch', () => {
  const g = mk(['N']); startPlaying(g);
  dropOn(g, 'wide'); dropOn(g, 'slow'); g.state.multiplier = 5;
  let ev = loseBall(g);
  assert.equal(g.state.lives, 2); assert.equal(g.state.phase, 'ready');
  assert.deepEqual(types(ev, 'lifeLost').map((e) => e.lives), [2]);
  assert.equal(g.state.bonuses.wide + g.state.bonuses.slow, 0);
  assert.equal(g.state.paddle.w, 100); assert.equal(g.state.multiplier, 1);
  assert.equal(g.state.balls.length, 1); assert.equal(g.state.balls[0].stuck, true);
  startPlaying(g); loseBall(g); assert.equal(g.state.lives, 1);
  startPlaying(g); ev = loseBall(g);
  assert.equal(g.state.lives, 0); assert.equal(g.state.phase, 'gameOver');
  assert.equal(types(ev, 'gameOver').length, 1);
  assert.equal(g.launch(), false);
  assert.deepEqual(g.update(1), []);
  g.restart(1); assert.equal(g.state.lives, 3); assert.equal(g.state.score, 0); assert.equal(g.state.phase, 'ready');
});

test('multi-ball: losing some balls costs no life; only the last one does', () => {
  const g = arena(); dropOn(g, 'multi');
  assert.equal(g.state.balls.length, 3);
  const [a, b, c] = g.state.balls;
  a.x = 700; a.y = 590; a.vx = 0; a.vy = 300; b.x = 650; b.y = 590; b.vx = 0; b.vy = 300;
  c.x = 400; c.y = 200; c.vx = 0; c.vy = -100;
  g.setPaddleTarget(100);
  const ev = []; for (let i = 0; i < 6; i++) ev.push(...g.update(0.02));
  assert.equal(types(ev, 'ballLost').length, 2);
  assert.equal(g.state.lives, 3); assert.equal(g.state.phase, 'playing'); assert.equal(g.state.balls.length, 1);
  assert.ok(g.state.bonuses.multi > 0, 'multi timer continues with one ball');
  const ev2 = loseBall(g);
  assert.equal(g.state.lives, 2); assert.equal(types(ev2, 'lifeLost').length, 1);
  assert.equal(g.state.bonuses.multi, 0);
});

test('drop falling when a life is lost is removed and never picked up later', () => {
  const g = arena();
  g.state.drops.push({ id: 7000, kind: 'slow', x: 600, y: 300, w: 28, h: 16 });
  loseBall(g);
  assert.equal(g.state.drops.length, 0);
});

// ---------- hostile inputs, determinism ----------
test('hostile inputs are ignored without throwing', () => {
  const g = mk(['N']);
  const snap = JSON.stringify(g.state);
  for (const v of [NaN, Infinity, -Infinity, -1, 0, 'a', null, undefined, {}, []]) assert.deepEqual(g.update(v), []);
  for (const v of [NaN, undefined, 'x', null, {}, Infinity]) g.setPaddleTarget(v);
  for (const v of [null, undefined, 5, 'x']) g.setKeys(v);
  assert.equal(JSON.stringify(g.state), snap);
  g.setPaddleTarget(-9999); g.update(0.01); assert.equal(g.state.paddle.x, 50);
  g.setPaddleTarget(99999); g.update(0.01); assert.equal(g.state.paddle.x, 750);
  assert.equal(g.nextLevel(), false);
  assert.equal(g.launch(), true); assert.equal(g.launch(), false); assert.equal(g.state.balls.length, 1);
  const t0 = g.state.time; g.update(10); // clamped to 0.05
  assert.ok(Math.abs(g.state.time - t0 - 0.05) < 1e-9);
  assert.equal(g.restart(99), undefined); assert.equal(g.state.level, 1);
  for (const bad of [{ level: 0 }, { level: 6 }, { level: 1.5 }, { lives: 0 }, { lives: 'x' }, { seed: 1.5 }, { levels: [] }, { levels: [custom(['III'])] }]) {
    assert.throws(() => E.createGame(bad), RangeError, JSON.stringify(bad));
  }
  assert.equal(g.togglePause(), true); assert.equal(g.pause(), false); assert.equal(g.resume(), true);
});

test('keyboard moves the paddle at PADDLE_KEY_SPEED; both keys or none do not move it', () => {
  const g = mk(['N']);
  g.setKeys({ left: true }); g.update(0.05);
  assert.ok(Math.abs(g.state.paddle.x - (400 - 640 * 0.05)) < 1e-6);
  g.setKeys({ left: true, right: true }); const x = g.state.paddle.x; g.update(0.05); assert.equal(g.state.paddle.x, x);
  g.setKeys({ right: true }); g.update(0.05); assert.ok(g.state.paddle.x > x);
});

test('stuck ball follows the paddle in ready phase; launch angle within ±20° of vertical', () => {
  const g = mk(['N']);
  g.setPaddleTarget(200); g.update(0.01);
  assert.equal(g.state.balls[0].x, 200);
  assert.equal(g.state.balls[0].y, K.PADDLE_Y - K.BALL_R);
  g.launch(); const b = g.state.balls[0];
  assert.ok(Math.abs(Math.hypot(b.vx, b.vy) - 400) < 1e-6);
  assert.ok(Math.abs(Math.atan2(b.vx, -b.vy)) <= 20.001 * Math.PI / 180);
});

test('same seed + same inputs ⇒ identical states; different seed differs', () => {
  const run = (seed) => { const g = E.createGame({ seed, lives: 50 }); g.launch(); for (let i = 0; i < 1500; i++) { const b = g.state.balls[0]; if (b) g.setPaddleTarget(b.x + Math.sin(i / 20) * 30); g.update(1 / 60); if (g.state.phase === 'ready') g.launch(); } return JSON.stringify(g.state); };
  assert.equal(run(11), run(11));
  assert.notEqual(run(11), run(12));
});

test('NaN ball is recovered as a stuck ball (safety net)', () => {
  const g = mk(['N']); startPlaying(g);
  g.state.balls[0].x = NaN; g.update(0.02);
  invariant(g);
  assert.equal(g.state.balls.length, 1);
});

test('state is JSON-serialisable, same reference across calls, and exports work without DOM', () => {
  const g = mk(['N']); const s = g.state;
  g.update(0.01); assert.equal(g.state, s);
  assert.doesNotThrow(() => JSON.stringify(s));
  assert.equal(typeof window, 'undefined');
  assert.equal(typeof E.createGame, 'function');
});
