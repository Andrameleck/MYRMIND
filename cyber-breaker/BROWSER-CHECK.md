# Browser check (real run, 2026-12-12)

Setup: headless Chromium 1255 (Playwright build) driven over the DevTools protocol, opening
`file:///.../cyber-breaker/index.html` directly (no server). Scripts lived in /tmp, not in the repo.
Real key and mouse events were sent with `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent`.

| Check | Result |
|---|---|
| Console / exceptions / failed loads over two full sessions | 0 messages (no error, no warning, no 404) |
| Initial state | phase `ready`, 3 lives, score 0, level 1, 36 bricks remaining |
| Mouse move | paddle follows (logical x conversion) |
| Space | launches the ball, phase `playing` |
| `P` twice | `paused` then back to `playing` |
| Ball auto-tracked by mouse for 15 s | score rose 0 → 90, multiplier 2, bricks 36 → 27 |
| Keys `2`..`5` | each level loads in `ready` (48 / 60 / 66 / 92 destructible bricks) |
| Ball left idle | 3 lives lost → `gameOver`; Space → new game `ready`, 3 lives, score 0 |
| HUD | screenshots show score, level, multiplier, lives, and 4 bonus bars with remaining seconds (bonus timers were set through the debug hook `window.__cyber`) |

Not verified in a browser: audio is not audible in headless mode (only that `AudioContext` exists and no error is raised);
a full level clear, bonus pickup by real drops and a pointer-less touch session were not played end to end (covered by the engine tests).
Manual step for a human: open index.html, click once, listen for sounds.
