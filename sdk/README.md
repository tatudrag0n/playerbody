# PlayerBody TypeScript SDK

A small TypeScript SDK for PlayerBody protocol v0: an HTTP client, pure waypoint,
parkour and melee-combat controllers, a `walk-to` CLI, and `node:test` coverage. It runs TypeScript directly on
Node.js 26 (native type stripping) and has no runtime dependencies. TypeScript and
Node type definitions are dev dependencies only.

## Install and verify

From the repository root:

```sh
npm --prefix sdk install
npm --prefix sdk test
npm --prefix sdk run typecheck
```

Or from inside `sdk/`:

```sh
npm install
npm test
npm run typecheck
```

From `sdk/`, the package also exposes a convenience script:

```sh
npm run walk-to -- --x 120 --z -40 --json
```

npm scripts run with `sdk/` as their working directory, so the default
`./run/config/playerbody.token` lookup is relative to `sdk/`. When using this script
with the repository's token, pass `--token-file ../run/config/playerbody.token` or set
`PLAYERBODY_TOKEN`/`PLAYERBODY_TOKEN_FILE`. Direct `node sdk/src/cli.ts ...`
invocations from the repository root resolve `./run/config/playerbody.token` there.

Node.js 26 or newer is required. `tsc --noEmit` type-checks source and tests; it does
not build or emit JavaScript.

## walk-to CLI

Run from the repository root:

```sh
node sdk/src/cli.ts walk-to --x 120 --z -40
node sdk/src/cli.ts walk-to --x 120 --z -40 \
  --url http://127.0.0.1:8734 \
  --token-file ./run/config/playerbody.token \
  --timeout-ms 60000 --stop-radius 0.75 --json
```

The CLI polls `GET /v0/state` at 20 Hz (one state poll and at most one input POST per
50 ms tick), sends `POST /v0/input` with an increasing `seq`, and waits for a
connected player first. It handles a disconnect by polling without sending input and
resumes if the world comes back before the timeout. An input `409` (world left
between state and input) is retried on the next tick.

After the walk ends for any reason (arrival, timeout, signal, or an error after the
client is created), the CLI sends `POST /v0/stop` with a separate two-second request
timeout. Ctrl+C/SIGINT exits 130 and SIGTERM exits 143 after that stop attempt.

| Option | Meaning | Default |
| --- | --- | --- |
| `--x X` | Target X coordinate (required) | - |
| `--z Z` | Target Z coordinate (required) | - |
| `--url URL` | PlayerBody base URL | `http://127.0.0.1:8734` |
| `--token-file PATH` | Explicit bearer-token file | normal token lookup |
| `--timeout-ms N` | Whole-walk timeout, positive integer | `30000` |
| `--stop-radius N` | Arrival radius in blocks, `>= 0` | `0.5` |
| `--json` | One JSON result line on stdout | human-readable line |
| `-h`, `--help` | Show usage | - |

`--x` and `--z` accept negative and inline (`--x=-3`) values. Unknown options and
missing values exit 2 with usage on stderr. Human-readable results go to stdout;
stop failures also print a warning to stderr.

### JSON result

`--json` writes exactly one object to stdout. A successful run looks like:

```json
{
  "ok": true,
  "reached": true,
  "reason": "arrived",
  "target": { "x": 120, "z": -40 },
  "stopRadius": 0.5,
  "position": { "x": 119.7, "y": 64, "z": -40.1 },
  "distance": 0.32,
  "elapsedMs": 3450,
  "seq": 68,
  "stop": { "ok": true }
}
```

`reason` is `arrived`, `timeout`, `aborted`, or `error`. Timeout/abort/error results
have `ok: false`, `reached: false`, and an `error: { code, message, ... }`; HTTP
errors may also carry `status` and `serverCode`. `position` and `distance` are
`null` if no connected state was observed. `stop` is always present and is
`{ "ok": true }` after a successful stop. If stop fails after arrival, the report
has `ok: false`, `reason: "arrived"`, `reached: true`, and
`error.code === "stop_failed"`, and the exit code is 1.

| Exit code | Meaning |
| --- | --- |
| `0` | Arrived and stopped |
| `1` | Timeout, runtime/HTTP/token error, or stop failure |
| `2` | Invalid command line |
| `130` / `143` | SIGINT / SIGTERM after the stop attempt |

## BodyClient

```ts
import { BodyClient, BodyHttpError } from './src/index.ts';

const client = new BodyClient({ baseUrl: 'http://127.0.0.1:8734' });

await client.health(); // GET /v0/health, no Authorization header
const state = await client.waitForWorld({ timeoutMs: 10_000 });

const accepted = await client.input({
  seq: 1,
  lease_ms: 250,
  keys: { forward: true, sprint: true },
  look: { yaw: -90, pitch: 0 },
});

try {
  await client.input({ seq: 2 });
} catch (error) {
  if (error instanceof BodyHttpError) {
    console.error(error.status, error.code, error.message, error.body);
  }
}

await client.stop(); // POST /v0/stop
```

| Method | Request | Notes |
| --- | --- | --- |
| `health(signal?)` | `GET /v0/health` | No auth. |
| `state(signal?)` | `GET /v0/state` | Bearer auth. |
| `input(request, signal?)` | `POST /v0/input` | Bearer auth, JSON body. A 409 throws `BodyHttpError`. |
| `stop(signal?)` | `POST /v0/stop` | Bearer auth. An empty 2xx response becomes `{ ok: true }`. |
| `waitForWorld({ timeoutMs?, pollIntervalMs?, signal? })` | Polls `state()` | Resolves once `connected && player`; defaults: 30000 ms timeout, 100 ms interval. |

`BodyHttpError` exposes `status`, `code` and `serverMessage` from
`{ error: { code, message } }` when present, the original parsed `body`, and a
`message` suitable for display. `waitForWorld` throws `WaitForWorldTimeoutError`
after its budget, or the caller's abort reason when its `signal` aborts. Requests
accept an optional `AbortSignal`.

`BodyClient` options: `baseUrl`, `token`, `tokenFile`, `cwd`, `env`, `platform`,
`homedir`, and `appData`. The last six make token resolution testable/embeddable;
normally only `baseUrl` (and possibly `tokenFile`) is needed. A base URL trailing
slash is normalized, and query strings/fragments are rejected.

### Interaction inputs (v0.2.0)

`attack` and `use` are held keys, just like `forward`: `true` keeps the button
held while the lease is renewed; send `false` (or let the lease expire) to release
it. `select_slot` (0..8) and `close_screen` are one-shot fields on that request.
Each input still replaces the whole held-key set, so include any keys you want to
keep holding on the same request.

```ts
let seq = 0;

await client.input({ seq: ++seq, lease_ms: 250, keys: { use: true } });    // hold use
await client.input({ seq: ++seq, lease_ms: 250, keys: { use: false } });   // release use
await client.input({ seq: ++seq, lease_ms: 250, keys: { attack: true } }); // hold attack
await client.input({ seq: ++seq, lease_ms: 250, keys: { attack: false } });

await client.input({ seq: ++seq, select_slot: 3 }); // one-shot slot change

const observed = await client.state();
if (observed.screen_open) {
  await client.input({ seq: ++seq, close_screen: true }); // one-shot close
}
```

While `state.screen_open` is true, the mod does not apply movement, look, slot
selection, attack, or use input; send `close_screen: true` to close the screen
first. `screen_type` identifies the open screen (or is null/absent). Player observations
may also include `hotbar` (nine slots), `off_hand`, `attack_strength` (0..1),
`using_item`, and `breaking`.

### Token resolution

For normal use (no explicit options), the bearer token is resolved in this order:

1. `PLAYERBODY_TOKEN` environment variable
2. `PLAYERBODY_TOKEN_FILE` environment variable (path relative to cwd allowed)
3. `./run/config/playerbody.token` relative to the current working directory
4. The OS Minecraft directory:
   - Windows: `%APPDATA%\.minecraft\config\playerbody.token`
   - macOS: `~/Library/Application Support/minecraft/config/playerbody.token`
   - Linux/other: `~/.minecraft/config/playerbody.token`

Whitespace and a leading UTF-8 BOM are trimmed. Explicit `token` and `tokenFile`
constructor options (and CLI `--token-file`) take precedence over environment
variables. A selected token file that is missing or empty raises
`TokenResolutionError`; absent default-location files are skipped. Token values are
never included in errors or logs.

Token resolution is lazy: `health()` works without a token, and an authenticated
call resolves and caches the token on first use.

## WaypointFollower

`WaypointFollower` is a pure state-to-input controller. It does not perform HTTP,
call stop, or read the clock itself; the caller sends its commands and calls
`client.stop()` when finished.

```ts
import { WaypointFollower } from './src/index.ts';

const follower = new WaypointFollower({ x: 120, z: -40, stopRadius: 0.5 });

const state = await client.state();
if (!follower.isAtTarget(state)) {
  const command = follower.next(state);
  if (command !== null) await client.input(command);
}
await client.stop();
```

`next(state)` returns `null` when `connected` is false or `player` is absent. It
returns a complete `InputRequest`-shaped command otherwise:

```ts
{
  seq: 1,
  lease_ms: 250,
  keys: {
    forward: true, back: false, left: false, right: false, jump: false,
    sneak: false, sprint: true, attack: false, use: false
  },
  look: { yaw: -90, pitch: 0 }
}
```

Every non-null call consumes one strictly increasing `seq`, starting at
`initialSeq + 1` (first default `seq` is 1). A `null` call does not consume one.
At the target, `next()` returns a command with all nine keys false;
`isAtTarget(state)` and `distanceToTarget(state)` are also available.

### Steering and movement rules

- Coordinates are horizontal: `dx = target.x - position.x`, `dz = target.z - position.z`.
  Minecraft yaw is used: `yaw = atan2(-dx, dz)` in degrees, so 0 faces +Z and 90 faces -X.
  Yaw is wrapped to `[-180, 180)` and turns take the shortest signed path.
- Each command may change yaw by at most
  `turnRateDegPerSec * min(elapsedMs, maxDtMs) / 1000` degrees. `elapsedMs` is the
  non-negative difference between consecutive `state.now_ms` values (a backwards
  clock reset contributes one zero-dt tick, then resumes from the new timestamp); the
  first non-null command uses `initialDtMs`. The commanded yaw after this bounded turn
  is used for alignment.
- The follower is aligned when its commanded yaw is within `alignmentToleranceDeg` of
  the target yaw. When aligned and not braking, it sets `forward: true` and
  `sprint: true` (unless `sprint: false` was configured). It never strafes,
  attacks, or uses items: `attack` and `use` are always explicitly false.
- Braking is skipped while airborne; pressing back in midair just kills forward momentum.
  On the ground, braking uses the velocity projection onto the target direction:
  `v = max(0, velocity.x * ux + velocity.z * uz)`, where `(ux, uz)` is the unit
  direction to the target. With `remaining = distance - stopRadius`, it brakes when
  `remaining <= v * dtSeconds + v * v / (2 * brakeDeceleration)`. An aligned
  follower that must brake sets `back: true` and releases forward/sprint; if it is
  not aligned yet it coasts. A velocity pointing sideways or away is not braking.
- While not at the target, `jump` is `on_ground && horizontal_collision`. It is false
  for airborne, unobstructed, and at-target states.
- When `distance <= stopRadius`, every key is false (including jump, attack, and use),
  regardless of velocity.

| Option | Default | Constraint / meaning |
| --- | --- | --- |
| `x`, `z` | required | finite target coordinates |
| `stopRadius` | `0.5` | `>= 0` blocks |
| `turnRateDegPerSec` | `120` | `>= 0` degrees/second |
| `alignmentToleranceDeg` | `10` | `0..180` degrees |
| `brakeDeceleration` | `6` | `> 0` blocks/second squared |
| `leaseMs` | `250` | integer `50..1000` ms, sent as `lease_ms` |
| `sprint` | `true` | whether to hold sprint while moving forward |
| `initialSeq` | `0` | non-negative safe integer |
| `initialDtMs` | `50` | time budget for the first non-null turn |
| `maxDtMs` | `1000` | clamp for elapsed state time between commands |

`look.pitch` preserves the observed `player.pitch`; the follower only controls yaw.

## ParkourFollower (v0.3.0)

`ParkourFollower` composes `WaypointFollower` with a support scan over the player's
visible `senses.blocks`. It detects a missing-support edge in the direction of the
current waypoint, searches for a landing block, and either sprint-jumps or brakes.
It uses only the BodyLink observation; no terrain memory or server query is involved.

```ts
import { ParkourFollower } from './src/index.ts';

const follower = new ParkourFollower({
  x: 12.5, z: 22, targetY: 201,
  jumpTriggerDistance: 0.7,
});

const state = await client.state();
if (!follower.isAtTarget(state)) {
  const command = follower.next(state);
  if (command !== null) await client.input(command);
}
await client.stop();
```

`analyzeGap(state)` exposes the current scan result:
`{ action: 'none' | 'jump' | 'unsafe', edgeDistance, landingDistance, gapWidth }`.

Parkour-specific options (all extend `WaypointFollowerOptions`):

| Option | Default | Meaning |
| --- | ---: | --- |
| `lookAhead` | `1.2` | Distance to scan for the first missing support. |
| `jumpTriggerDistance` | `0.5` | Jump when the edge is this close; must not exceed `lookAhead`. The benchmark uses `0.7` to balance early triggering against overshooting a 3-block gap at 20 Hz. |
| `landingSearch` | `4.5` | Maximum distance to scan for a landing block. |
| `maxGapJump` | `3.0` | Maximum measured gap width; two `probeStep` units of grid tolerance are allowed. |
| `minJumpSpeed` | `3.5` | Minimum horizontal speed before attempting a jump. |
| `probeStep` | `0.05` | Support-scan step. |
| `targetY` | unset | If set, arrival also requires `on_ground` at this feet height (within 0.35 blocks). |

Behavior details that matter for landings:

- A jump takes precedence over the base follower's final-target brake when the player is aligned.
- While airborne, the follower keeps forward/sprint toward the target instead of going neutral when it crosses the horizontal target radius. It does not brake in midair.
- If the gap is too wide, no landing is visible, or speed is below `minJumpSpeed`, `action` is `unsafe` and a forward command is replaced with backward braking.
- For a chain of parkour waypoints, create one follower per waypoint. The benchmark gives intermediate waypoints a high `brakeDeceleration` (pass-through) and uses normal braking on the last one; it requires grounded arrival at the platform height.

## CombatFollower (v0.4.0; v0.5.0 adds creeper/shield/critical, v0.6.0 adds player targeting and PvP shield timing, v0.6.1 adds golden-apple healing)

`CombatFollower` is a pure melee policy over the same BodyLink observation. It
selects a visible hostile entity from `senses.entities` (using the additive
`hostile`, hitbox and `velocity` fields), aims at the client-visible hitbox centre,
closes to melee range, keeps spacing and attacks at the vanilla weapon cooldown.
It never reads mob health, equipment or server state.

```ts
import { CombatFollower } from './src/index.ts';

const fighter = new CombatFollower({ targetPriority: ['minecraft:skeleton'] });
const command = fighter.next(state);
if (command !== null) await client.input(command);
```

`next(state)` returns a complete input command, or `null` when no connected player is
available. `targetId` and `target(state)` expose the current hostile. With no visible
hostile the command is neutral (all keys false, current look).

| Option | Default | Meaning |
| --- | ---: | --- |
| `targetTypes` | all hostiles | Restrict targets to these entity type ids. |
| `targetPriority` | `[]` | Prefer the first matching type among visible hostiles. |
| `maxTargetDistance` | `24` | Ignore hostiles farther than this many blocks. |
| `attackRange` | `3.0` | Centre-to-player melee attack distance. |
| `approachDistance` | `2.4` | Stop pressing forward inside this horizontal distance. |
| `sprintDistance` | `4.5` | Sprint while approaching beyond this distance. |
| `retreatDistance` | `1.25` | Step backward inside this distance. |
| `turnRateDegPerSec` | `1080` | Bounded yaw and pitch turn rate. |
| `alignmentToleranceDeg` | `8` | Yaw error allowed before aiming/attacking. |
| `pitchToleranceDeg` | `10` | Pitch error allowed before attacking. |
| `attackCooldownThreshold` | `0.95` | Minimum observed `attack_strength` for a new click. |
| `strafe`, `strafeIntervalMs` | `false`, `600` | Optional alternating strafe in melee range; flips on `horizontal_collision`. |
| `targetPlayers` | `false` | Include other `minecraft:player` entities as targets (PvP). |
| `shield` | `false` | Hold `use` while closing to raise an off-hand shield; release for melee attacks. |
| `shieldBetweenAttacks` | `false` | Keep the shield raised between clicks. The controller lowers it for one full tick before attacking, because vanilla ignores attacks while a shield is in use. Requires `shield`. |
| `avoidBlockedAttacks` | `false` | Do not click while the target's shield is raised (sword-only opening timing). |
| `weaponSlot`, `shieldBreakerSlot` | unset | Switch between a primary weapon and an axe based on the target's `blocking` field. |
| `bowSlot`, `bowMinDistance` | unset, `6` | Use a bow beyond this distance, then switch to `weaponSlot` inside it. |
| `bowDrawMs`, `bowCooldownMs` | `1000`, `500` | Hold use to draw; wait after releasing an arrow. |
| `bowArrowSpeed`, `bowGravity` | `3`, `0.05` | Arrow speed in blocks/tick and gravity for lead/drop aiming. |
| `healBelow` | `0` (off) | Start eating a healing item when health is at or below this value. |
| `healSlot`, `healItem` | auto, `minecraft:golden_apple` | Hotbar slot and item id used for healing; auto-finds the item when the slot is omitted. |
| `healDurationMs`, `healRetreat` | `1800`, `true` | Hold `use` this long, then return to the previous slot; back away while eating. |
| `criticalHits` | `false` | Jump in melee range and attack only while falling for critical hits. |
| `creeperEvasion`, `creeperRetreatSwelling`, `creeperSafeDistance` | `true`, `0.25`, `6.5` | Retreat from a swelling creeper and return only after it is safe. |
| `leaseMs` | `250` | Input lease sent on every command. |
| `initialSeq`, `initialDtMs`, `maxDtMs` | `0`, `50`, `1000` | Sequence and time-step controls. |

Combat-specific rules:

- An attack is a **one-tick click**. The controller sets `attack: true` only when the current `looking_at` is the target entity, the target is in range, yaw/pitch are aligned, and `attack_strength >= attackCooldownThreshold`; the next command releases it. In Minecraft 26.4.1 entity attacks consume click edges (`KeyMapping.consumeClick`), so holding attack alone does not keep attacking a mob.
- Because the crosshair must be on the target entity, the controller never accidentally starts mining a block while trying to attack a mob.
- Target selection keeps the current target while it remains visible and uses `targetPriority` when selecting a new one. The benchmark uses this to prioritize skeletons in mixed groups.
- Hostility defaults to the additive `hostile` field; for older observations the controller falls back to a set of common hostile entity type ids.
- The v0.5 mob benchmark uses no strafing; v0.6 PvP profiles use strafing and shields.
- For creeper targets the controller uses the creeper-only `swelling` field to retreat (turning away and sprinting) once swelling reaches `creeperRetreatSwelling`; it does not attack while retreating and returns after swelling is at most 0.01 and distance is at least `creeperSafeDistance`.
- `shield: true` raises an off-hand shield while closing distance and releases it for melee attacks. `criticalHits: true` jumps while in melee range and attacks only while falling. Both are opt-in and validated by dedicated benchmark scenarios.
- Creeper `swelling` and `ignited` fields, living-entity `blocking`/`using_item` fields, and the optional `sense_fov` config cone (default 360°) are additive protocol additions. `blocking`/`using_item` let a PvP controller see an opponent shield or item use.
- PvP: set `targetPlayers: true` and give the opponent a visible `minecraft:player` entity. `shield: true, shieldBetweenAttacks: true` is the tested PvP shield policy; the recommended benchmark profile also gives the agent an iron axe to break shields. Optional `healBelow` makes the controller select a golden apple from the observed hotbar, back away while eating for `healDurationMs`, and return to the previous slot.

## Programmatic walk loop

`walkTo(client, options)` is exported for callers that want the CLI's loop without
argument parsing or signal handlers. It defaults to a 30000 ms timeout and 50 ms
poll interval, waits for the world with `waitForWorld`, sends at most one command per
tick, ignores input 409 races, and returns `WalkResult` objects for arrival,
timeout, or abort. HTTP/token errors are thrown. It deliberately does **not** call
`client.stop()`; the caller owns cleanup (the CLI does this in a `finally` block).

## Tests

The `node:test` suite uses synthetic `WorldState` observations for controller tests
and a real local HTTP fake server for client, walk-loop, and spawned-CLI tests. It
covers health/auth behavior, request bodies, 409 `BodyHttpError`, token precedence,
  yaw/turn limits, braking projections, jump gating, airborne momentum, gap scans,
  combat target selection/priority, aiming, approach/retreat, cooldown-gated attack clicks,
  sequence monotonicity, 20 Hz
polling, JSON output, timeout handling, stop-on-exit, and interaction field typing
(`select_slot`, `close_screen`, `screen_open`, `screen_type`, `hotbar`,
`off_hand`, `attack_strength`, `using_item`, and `breaking`).

## Source layout

- `src/index.ts` - public exports
- `src/types.ts` - protocol v0 types
- `src/client.ts` - `BodyClient`, `BodyHttpError`, `waitForWorld`
- `src/token.ts` - token lookup and OS Minecraft paths
- `src/follower.ts` - `WaypointFollower` and yaw helpers
- `src/parkour.ts` - `ParkourFollower`, gap analysis and parkour landing rules
- `src/combat.ts` - `CombatFollower`, hostile targeting and melee click policy
- `src/walk.ts` - reusable polling loop
- `src/cli.ts` - `walk-to` argument parsing, output, signals, stop-on-exit

Live-server behavior is outside this package's unit tests; the protocol behavior
above is validated against the fake HTTP server.
