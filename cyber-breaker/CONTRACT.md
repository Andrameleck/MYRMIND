# CONTRACT — Cyber Breaker (frozen; changes only via hive_signal to sonnet_1)

Casse-brique canvas, zéro dépendance, zéro build, ouvert via `file://`. Code/identifiants en anglais.

## 1. Files and ownership (as delivered: flat layout, no `js/` folder)

| Owner | Files |
|---|---|
| **Engine** | `engine.js` (levels embedded), `tests/engine.test.cjs` |
| **Front** | `index.html`, `style.css`, `game.js` (audio, particles, renderer, input and loop in one file), `README.md`, `BROWSER-CHECK.md` |
| Lead | `CONTRACT.md` |

Nobody touches files outside its list or anything outside `cyber-breaker/`. No commit.

Script order in `index.html` (classic `<script src>`, **no** `type="module"`, no `fetch`, no `import`):
`engine.js`, then `game.js`.

## 2. Module format

`engine.js` is a single UMD-lite file, DOM-free, containing the levels, the engine and the constants:

```js
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;          // Node: require('../engine.js')
  else { root.CyberLevels = api.Levels; root.CyberEngine = api; }                   // browser / file://
})(typeof globalThis !== 'undefined' ? globalThis : this, function () { ... return { CONST, Levels, createGame }; });
```

- Exports (both in Node and as `CyberEngine` global): `CONST` (§3), `Levels` (§4, also exposed alone as the global `CyberLevels` in the browser), `createGame(options)` (§5). There is no separate levels module and no `require('./levels.js')`.
- `options.levels` (§5), when given, replaces **only the `LEVELS` array** used by that game; `Levels.parse` and `Levels.validate` are always the embedded ones, never taken from options.
- No `window`, `document`, `Math.random`, `Date`, `performance` in `engine.js`: all randomness through the seeded RNG (mulberry32, `seed` option, default 1). Same seed + same call sequence ⇒ identical state (tests rely on it).
- Globals created by scripts: `CyberLevels`, `CyberEngine` (from `engine.js`). `game.js` reads `window.CyberEngine`, hosts audio, particles, rendering and input internally (no `CyberAudio`/`CyberFX`/`CyberRender` globals), and is the only file touching DOM events/`requestAnimationFrame`.

## 3. Units and geometry

Logical field `W=800 × H=600`, origin top-left, +y down, pixels. Time in **seconds**, speed in px/s. Renderer scales the canvas (devicePixelRatio, CSS letterbox) but the engine never sees it; mouse x converted to logical by `game.js`.

| Const (exported in `CyberEngine.CONST`) | Value |
|---|---|
| `W,H` | 800, 600 |
| `BRICK_W,BRICK_H,GAP` | 56, 22, 4 (pitch 60 × 26) |
| `COLS` | 12 (grid width 716, `GRID_X=42`) ; `GRID_Y=60`; max rows 12 |
| `PADDLE_Y` (top edge) / `PADDLE_H` | 560 / 14 |
| `PADDLE_W` / `PADDLE_W_WIDE` | 100 / 160 |
| `PADDLE_KEY_SPEED` | 640 px/s |
| `BALL_R` | 7 |
| `MAX_SPEED` | 1200 (hard cap any ball ever) |
| `SLOW_FACTOR` | 0.6 |
| `DROP_SPEED`, `DROP_W`,`DROP_H` | 150 px/s, 28, 16 |
| `MAX_BALLS` | 6 |
| `MULT_MAX` | 10 |
| `START_LIVES` | 3 |
| `STEP` | 1/120 s |
| `DURATION` | `{multi:15, pierce:8, wide:12, slow:10}` s |
| `DROP_CHANCE` | 0.18 per destroyed brick (seeded rng) |

Brick cell (c,r) ⇒ `x = GRID_X + c*60`, `y = GRID_Y + r*26`, size 56×22.

## 4. Levels API (`CyberEngine.Levels`, global alias `CyberLevels`)

```
CyberLevels.LEVELS : Array<{ name:string, speed:number, rows:string[] }>   // length exactly 5
CyberLevels.parse(level) -> { cols:12, rows:n, cells: Array<Array<null|'N'|'R'|'X'|'I'>> }
CyberLevels.validate(level) -> { ok:boolean, errors:string[] }             // never throws on bad data
CyberLevels.COLS = 12
```

`rows[i]` is a string of exactly 12 chars: `.` empty, `N` normal (hp 1), `R` reinforced (hp 3), `X` explosive (hp 1), `I` indestructible. 1 ≤ rows ≤ 12 (so bricks end above y=`GRID_Y+12*26`=372, leaving ≥ 188 px above the paddle).

Progression (`speed` = initial ball speed px/s): L1 380, L2 410, L3 440, L4 470, L5 500. Brick count and variety grow: L1 only N (+ few R from row ≥ 1, no X/I allowed to be required), L2 adds R, L3 adds X, L4 adds I walls with openings, L5 dense mix of all four. Each level ≥ 24 destructible bricks, L5 ≥ 60.

**Accessibility rule (validated; `validate` must enforce, and all 5 shipped levels must pass):**
1. Grid cells outside the 12×rows rectangle count as free space (the ball can circulate left, right, above and below the grid).
2. Flood fill (4-neighbour) over *empty* cells starting from the outside. A destructible brick (`N`,`R`,`X`) is **reachable** iff at least one of its 4 neighbours is the outside or a flood-reached empty cell.
3. Every destructible brick must be reachable. A destructible brick whose 4 neighbours are all `I` / other bricks not opened by a destructible neighbour is still OK as long as chain-removal by destroying neighbours is possible: therefore reachability is evaluated **ignoring destructible bricks as obstacles after they are destroyed**, i.e. the check is: *iteratively remove every destructible brick adjacent to reached space, add it to reached space, repeat to fixpoint; fail if any destructible brick remains.* (Thus a destructible brick sealed only by `I` cells is an error; one behind other destructible bricks is fine.)
4. Corridors: any empty cell used as entry must be ≥ 1 cell wide (56 px > ball diameter 14), automatically true with the grid.
5. Errors also: wrong row length, unknown char, rows out of 1..12, fewer than 1 destructible brick, speed outside 300..700.

## 5. Engine API

```
const game = CyberEngine.createGame({ seed?:int=1, level?:1..5 = 1, levels?:Level[], lives?:int>=1 = 3 });
```
`levels` (optional) replaces only the `LEVELS` array (§4); `parse`/`validate` are always the embedded ones (§2).
Invalid options ⇒ `throw RangeError` (level not integer in 1..levels.length, lives not integer ≥1, levels invalid per `validate`). `game.state` is a plain JSON-serialisable object, **mutated in place** (same reference for the game's lifetime); renderers read it, never write it.

Methods (all synchronous, never throw on bad runtime values; invalid input is ignored and noted):

| Method | Behaviour |
|---|---|
| `update(dt) -> Event[]` | Advance simulation by `dt` s. Non-finite or ≤ 0 ⇒ no-op, returns `[]`. `dt` clamped to 0.05. Runs `ceil(dt/STEP)` equal sub-steps. Returns events emitted during the call (also appended nowhere else: the array is fresh each call). Does nothing in phases `paused`, `levelComplete`, `gameOver`, `victory` (returns `[]`; `state.time` frozen). In phase `ready` only the paddle moves and the stuck ball follows it. |
| `setPaddleTarget(x)` | Mouse input: absolute paddle **centre** x in logical px; clamped to `[w/2, W-w/2]`. Non-finite ignored. Sets `paddle.target = x` and clears key mode: the paddle moves to the target instantly at the start of the next sub-step (mouse teleports; each sub-step treats the paddle as static). |
| `setKeys({left?:bool, right?:bool})` | Keyboard input, level-triggered. While exactly one is true the paddle centre moves `±PADDLE_KEY_SPEED·dt` and `paddle.target` follows it; both or none ⇒ no keyboard motion (target kept). |
| `launch() -> boolean` | Phase `ready` ⇒ release the stuck ball with speed `levels[level-1].speed`, angle `-90° + rng∈[-20°,+20°]`, phase → `playing`, event `launch`; returns true. Else false. |
| `togglePause() -> boolean` / `pause()` / `resume()` | `playing` or `ready` ⇄ `paused` (remember `state.resumePhase`). Emits `pause`/`resume` events, retrievable through `game.drainEvents()`. Return value: true if the phase changed. Ignored in terminal phases. |
| `drainEvents() -> Event[]` | Returns and clears events produced by non-`update` methods (`launch`, `pause`, `resume`, `levelStart`). `game.js` must consume both sources. |
| `nextLevel() -> boolean` | Only in `levelComplete`: level+1 (or phase `victory` if it was the last level, event `victory`), returns true. Else false. Score/lives kept. |
| `restart(level?) -> void` | Fresh run (score 0, lives = initial, multiplier 1), level default 1. Allowed in any phase. This is also how a level is "selected" from the menu. |

### State shape (`game.state`)

```
phase: 'ready'|'playing'|'paused'|'levelComplete'|'gameOver'|'victory'
resumePhase: 'ready'|'playing'|null
level: 1..levelCount ; levelCount:5 ; lives:int ; score:int ; multiplier:1..MULT_MAX
best: int                       // best score in this game object's lifetime, for HUD
time: number                    // simulated seconds, advances only while playing/ready
field: {w:800,h:600}
paddle: {x:centre, y:560, w, h:14, target}
balls: [{id, x, y, vx, vy, r:7, stuck:boolean}]   // x,y = centre; stuck ⇒ riding the paddle
bricks: [{id, col,row, x,y,w,h, kind:'N'|'R'|'X'|'I', hp, maxHp, alive:boolean}]  // dead bricks stay in the array (alive:false), ids stable
drops: [{id, kind:'multi'|'pierce'|'wide'|'slow', x, y, w:28, h:16}]               // x,y = centre
bonuses: { multi:number, pierce:number, wide:number, slow:number }                 // remaining seconds, 0 = inactive
remaining: int                  // alive bricks with kind≠'I' ; level completes when it hits 0
```
`bonuses[k]` ≤ `DURATION[k]` always. HUD shows `bonuses[k]/DURATION[k]` as the bar.

### Events

`Event = { type:string, ...fields }`. All numbers in logical px/s units. Emitted in order of occurrence.

| type | fields |
|---|---|
| `levelStart` | `level` |
| `launch` | `ballId` |
| `wallHit` | `ballId, x, y, side:'left'|'right'|'top'` |
| `paddleHit` | `ballId, x, y, offset∈[-1,1]` (multiplier reset occurs here) |
| `brickHit` | `brickId, x, y, hp` (damaged, survives, includes `I` hit: hp unchanged) |
| `brickDestroyed` | `brickId, x, y, kind, points, multiplier` (the multiplier *used* for the points) |
| `explosion` | `x, y, brickIds[]` (centre of the exploding brick, neighbours it hit) |
| `multiplierChange` | `value` (after change; also emitted on reset) |
| `dropSpawn` | `dropId, kind, x, y` |
| `bonusPickup` | `kind, duration, refreshed:boolean` |
| `bonusExpire` | `kind` |
| `ballLost` | `ballId` |
| `lifeLost` | `lives` (remaining) |
| `levelComplete` | `level, score` |
| `gameOver` | `score` |
| `victory` | `score` |
| `pause` / `resume` | — |

## 6. Rules (normative)

**Phases.** New game ⇒ `ready` (ball stuck on paddle centre, y = `PADDLE_Y - r`). `launch` ⇒ `playing`. Ball lost with others remaining ⇒ continue. Last ball lost (ball `y - r > H`) ⇒ `lives -= 1`, event `ballLost` then `lifeLost`; `lives>0` ⇒ phase `ready`, new stuck ball, **all bonuses cleared** (bonus values 0, `bonusExpire` not emitted), drops removed, multiplier 1 (emit `multiplierChange` if it changed), bricks kept; `lives==0` ⇒ `gameOver`.

**Level end.** `remaining` counts alive bricks whose kind ≠ `I`. When it reaches 0 ⇒ phase `levelComplete`, event `levelComplete`, bonuses cleared, drops removed, balls removed. Indestructible bricks never count and may remain. `nextLevel()` loads next level in `ready` with bonuses cleared, multiplier 1, event `levelStart`; after level 5 ⇒ `victory`.

**Bricks.** `N` hp 1, `R` hp 3, `X` hp 1 (explodes), `I` immune. A normal bounce deals 1 damage. Destruction ⇒ `alive=false`, `remaining--`.

**Explosion.** When an `X` brick is destroyed (by ball, pierce or another explosion) its 8 neighbours (Chebyshev radius 1 cell) each take 1 damage (`R` loses 1 hp; `I` unaffected; `X` destroyed ⇒ chain, processed breadth-first with a visited set so each brick explodes once). Each destroyed brick, chained included, awards points and multiplier as below. One `explosion` event per exploding brick.

**Score and multiplier.** Base points on destruction: `N` 10, `R` 30, `X` 20. Non-lethal hit on `R`: +2 points (not multiplied), no multiplier change. Points added = `base * multiplier` where `multiplier` is the value **before** this destruction's increment; then `multiplier = min(MULT_MAX, multiplier+1)` (event `multiplierChange`). Chain/explosion destructions apply sequentially in BFS order. Any paddle contact by any ball ⇒ `multiplier = 1` (event only if it was > 1). `score` is an integer and never decreases. Losing a life resets multiplier to 1.

**Drops.** On each brick destruction, `rng() < DROP_CHANCE` ⇒ drop at brick centre, kind uniform among the 4 via the same rng (draw order: chance first, kind second, only if chance succeeded). Falls at `DROP_SPEED`; picked up when its rect overlaps the paddle rect (AABB, evaluated every sub-step); removed when `y - h/2 > H`. Pickups only in `playing`.

**Bonuses (cumulable, independent).**
- Pickup of kind k: `bonuses[k] = DURATION[k]` (**renewed to full, not added**); event `bonusPickup{refreshed: previous>0}`.
- Timers decrease by `dt` per sub-step while `playing` (not in `ready`, not `paused`); at ≤ 0 ⇒ 0 and `bonusExpire`.
- `multi`: on pickup (also when refreshing), if balls < 3, add balls until there are 3 (copies of the first non-stuck ball's position, speed identical, directions rotated by -25° and +25° from the source ball's direction, rng-free); never exceed `MAX_BALLS`. On expiry **exactly one ball is kept**: the one with greatest `y` (ties: lowest id); others removed silently (no `ballLost`, no life effect). If only one ball exists at expiry, nothing changes.
- `pierce`: a ball passes through `N`,`R`,`X` bricks without deflecting and **destroys them outright** (hp→0, explosive bricks explode); each brick is hit once per overlap (track `ball.pierced` set cleared when not overlapping). `I` still bounces the ball normally.
- `wide`: paddle `w = PADDLE_W_WIDE`; centre kept, clamped to the field. On expiry back to 100, clamped. Stuck ball keeps riding the centre.
- `slow`: effective ball speed = stored speed × `SLOW_FACTOR` while active; stored `vx,vy` are the unscaled velocity, the integrator multiplies by factor, so expiry returns to normal speed instantly with no drift.

**Ball dynamics.** Speed magnitude is constant except: +1.5 % per paddle hit up to `speed0 + 160` and never above `MAX_SPEED`. Paddle hit (only when `vy>0`): `offset = clamp((ball.x - paddle.x)/(paddle.w/2), -1, 1)`; new direction angle from vertical = `offset · 60°`, vy negative; speed kept. After any wall/brick bounce, enforce `|vy| ≥ 0.2·speed` (renormalise) to prevent horizontal-lock loops.

## 7. Continuous collision (anti-tunnelling) — normative

Per sub-step each ball has `remaining = STEP` seconds of motion. Loop (max 16 iterations per ball per sub-step, then the ball simply stops at its last safe position for the remaining time):
1. Velocity used = (vx,vy) × slowFactor. Displacement `d = v·remaining`.
2. For every solid candidate compute time of impact `t∈[0,1]` of the ball centre ray against the rectangle **expanded by r on each side** (swept circle vs AABB approximated by Minkowski square — the ball may graze a corner slightly early, never late). Candidates: left/right/top walls (planes at `x=r`, `x=W-r`, `y=r`), alive bricks (skipping bricks pierced when pierce active, except `I`), paddle (only if `vy>0` and ball bottom at start ≤ paddle top). Ray starting inside an expanded rect (numerical overlap) ⇒ resolve with the minimal-axis push-out first, no damage.
   **Pierce sweep (normative):** when pierce is active, `N`,`R`,`X` bricks are *not* solid candidates. Instead, for each motion segment `p0→p1` actually travelled in step 1 (before any reflection, from the start position to the next contact or to the end of the segment), collect every alive `N`,`R`,`X` brick whose expanded rect (rect grown by `r` on each side) is intersected by the segment, with entry time `t∈[0,1]` (slab test; a segment starting inside counts with `t=0`). Process them in ascending `t` (ties: lowest id), each once per segment: destroy it (hp→0, `alive=false`, normal destruction rules, explosion if `X`), no damage-then-bounce, no deflection. Bricks already in the ball's `pierced` set are skipped. `I` bricks remain solid candidates and bounce the ball as usual. Destruction via pierce during the sweep may trigger explosions whose neighbours are not on the segment: they take damage as in §6 and are not re-checked against this segment.
3. Take earliest `t` (ties: paddle, then bricks by lowest id, then walls; if the tie involves two bricks on corner the ball reflects on both axes). Advance centre to `contact − 1e-4·n`, reflect the velocity component along the hit normal (axis with the larger entry penetration for corner hits), apply hit effects, reduce `remaining` by `t·remaining`, repeat.
4. No hit ⇒ advance fully, done.
Guarantee tested: for any speed ≤ `MAX_SPEED` and `dt ≤ 0.05` a ball never ends a call with its centre inside an alive brick's expanded rect nor beyond a wall, and cannot cross a 22-px row of bricks, a 4-px gap, or the paddle top at ≥ 1200 px/s. Bottom of field (`y - r > H`) is not a wall.

## 8. Front-end contracts (`game.js`)

- Audio (internal to `game.js`, no global; roles: `resume()`, `setMuted(bool)`, `play(event)`, `muted`); WebAudio created lazily on first user gesture (`resume`), all sounds synthesised (oscillators/noise), no files; if `AudioContext` is missing or throws, every method is a silent no-op, **no console error**. `play(event)` maps engine events (`paddleHit, wallHit, brickHit, brickDestroyed, explosion, bonusPickup, bonusExpire, lifeLost, levelComplete, gameOver, launch`). Key `M` mutes.
- Particles (internal to `game.js`; roles: spawn from an event, update(dt), clear), bounded to ≤ 600 particles (oldest dropped), seeded or `Math.random` allowed here only. Reacts to events (burst on destroy, bigger on explosion, trail optional). `prefers-reduced-motion` ⇒ `game.js` reduces particle count ⇒ ≤ 1/4 particles, no screen shake.
- Renderer (internal to `game.js`; draws state + particles, handles resize): neon dark theme (near-black `#05060d` background, cyan `#00f0ff`, magenta `#ff2bd6`, yellow `#ffe600`, green `#39ff14`, red `#ff3355`), glow via `shadowBlur`, distinct look per brick kind (`R` shows remaining hp, `I` metallic hatched, `X` pulsing), HUD: score, lives, level, multiplier, one bar per active bonus with remaining seconds, overlay text per phase (ready: "Click / Space to launch", paused, level complete, game over, victory). Only the canvas is required; HUD may live in canvas.
- Loop and input in `game.js`: fixed loop `requestAnimationFrame`, `dt = min((now-last)/1000, 0.05)`, `update` events + `drainEvents()` → audio + fx. Input: mouse move ⇒ `setPaddleTarget`; click, `Space` or `ArrowUp` ⇒ `launch()` (in `levelComplete` ⇒ `nextLevel()`; in `gameOver`/`victory` ⇒ `restart(1)`); `ArrowLeft/Right` and `A/D` ⇒ `setKeys`; `P`/`Escape` ⇒ `togglePause`; `M` mute; `R` restart; keys `1`–`5` ⇒ `restart(n)` (level select, so all 5 levels are directly reachable); window blur / `visibilitychange` hidden ⇒ `pause()`. `preventDefault` on Space/arrows. Auto-play audio only after a gesture. Zero console output (no errors, no warnings) when opened via `file://`.
- Keyboard-only and mouse-only both fully playable; HUD text contrast ≥ 4.5:1; visible instructions line below/over the canvas.

## 9. Failure modes and hostile inputs (pinned)

- `update(NaN|Infinity|-1|0|'a')` ⇒ `[]`, state unchanged. `update(10)` ⇒ clamped to 0.05.
- `setPaddleTarget(NaN|undefined|'x')`, `setKeys(null)` ⇒ ignored, no throw. Mouse x outside field ⇒ clamped.
- `launch()` in non-`ready` ⇒ false, no state change. `nextLevel()` outside `levelComplete` ⇒ false. Double `launch` cannot spawn a second ball.
- Pausing in terminal phase ignored; `update` while `paused` ⇒ no motion, timers frozen.
- Huge `dt` accumulations cannot spiral: max 6 sub-steps per call.
- Balls never NaN: after each sub-step any ball with non-finite coords or zero speed is reset to the paddle as a stuck ball (event-free safety net, covered by a test).
- Two balls hitting the last brick same sub-step ⇒ `levelComplete` emitted exactly once.
- Explosion chain cannot loop (visited set) and counts each brick once in `remaining`.
- Pierce + explosive + multi cumulated: still consistent (`remaining` equals count of alive non-`I` bricks at all times — tests assert this invariant).
- Lost-life reset while a drop is falling ⇒ drop removed, never picked up later.
- Pickup while `paused` impossible (no update).

## 10. Tests (`node --test tests/`, file `tests/engine.test.cjs`) — no DOM, no deps

Must cover: (1) fast ball (v=1200, dt=0.05) cannot tunnel through a brick row, gap row, paddle, or walls, over ≥ 1000 seeded random trajectories; (2) score = base × multiplier, increments, cap `MULT_MAX`, reset on paddle hit; (3) all four brick kinds incl. R 3 hits, I immune, X chain; (4) level completes with `I` still alive and exactly once; (5) every bonus: pickup, duration decrement, renewal to full (not additive), expiry events, multi→exactly 1 ball kept (greatest y), pierce, wide clamp, slow restore; cumulation of all four; (6) lives: 3 → gameOver, bonuses cleared on life loss; (7) `validate` accepts all 5 shipped levels and rejects sealed-by-`I` brick, bad length, unknown char; (8) determinism with equal seed; (9) hostile inputs from §9; (10) pause freezes timers.
