# PlayerBody

**Give an agent a body, not a cheat menu.**

PlayerBody is an open-source **native body for Minecraft Java Edition agents**. An external agent sees a player-centric observation and drives the same inputs a player has: look, walk, sprint, jump, sneak, attack, use, and hotbar selection. No teleport, no noclip, no server plugin, no world edits. The body is a Fabric client mod; the brain stays outside the game and speaks **BodyLink v0** over loopback HTTP.

> **Status: v0.8.0 developer preview (Minecraft Java 26.4.1).** The body now includes **player-vs-player duels**: a two-client PvP benchmark, player targeting, opponent shield/item-use observation, shield-between-attacks timing, and optional golden-apple healing. The recommended iron axe profile beat scripted shield-strafing opponents 5/5; in a fair both-axe mirror duel the agent beat the user in 7.69 s with 8.4 health left (both started at 20.0), then won a five-round same-loadout human series 4–1. v0.8.0 adds an Ender Dragon fight controller and records a server-verified Ender Dragon defeat in the live End ([details](docs/ender-dragon.md)). v0.7.0 adds bow aiming, pillars/blocks/open-sky stages, enchanted gear, healing potions, tipped arrows and sword opening timing. Broader mob combat, FOV, parkour and the interaction layer remain included. See [PvP rules](docs/pvp.md), [Current evidence](#current-evidence) and [Roadmap](docs/roadmap.md).

![PlayerBody icon](src/main/resources/assets/playerbody/icon.png)

## Why another Minecraft agent project?

PlayerBody is deliberately narrow and measurable.

- **Native, not screen-scraping.** The Fabric client installs a `VirtualInput` into the local player. Vanilla `LocalPlayer` physics, collisions and the normal client→server packets do the rest. The server sees an ordinary player.
- **Player-legal, not privileged.** The body never sets position, velocity, block state, game mode, or server-side state. `look` sets the player's yaw/pitch (the same result as moving the mouse); movement comes from the keyboard inputs.
- **Interaction is vanilla interaction.** `attack` and `use` feed the same `KeyMapping` state and click events as a human mouse, so cooldowns, block breaking, placement, item use and release semantics stay vanilla. Hotbar selection uses the vanilla inventory slot; a screen is closed through the client UI.
- **Senses are local and bounded.** Nearby blocks and entities are collected in the client and filtered by the client's own line-of-sight raycast (and an optional configurable FOV cone, default 360° = off). Entity entries include only client-visible hitbox dimensions, Enemy status, observed velocity and (for living entities) shield/item-use flags — no health, equipment, or hidden entity list. No server query, ore map, or chest contents is exposed.
- **Leased control.** Every input command expires. If an agent stalls or crashes, vanilla keyboard control returns automatically. There is also an explicit stop endpoint.
- **A movement yardstick.** The included benchmark measures flat speed, slalom turning, a one-block step-up and step-down, a 180° turnaround, 1/2/3-block gap jumps, a mixed floating-platform course, and seeded held-out parkour layouts, with explicit anti-cheat-style sanity checks (speed and step size).
- **A combat yardstick.** Combat Benchmark v0.1 fights normal-AI zombies, husks, spiders, skeletons, a creeper, a witch, a shield skeleton, a carved-pumpkin enderman, a critical-hit zombie, two-mob pairs and a three-mob horde in a closed arena with iron gear, measuring kills, damage taken, attack clicks and deaths.
- **A PvP yardstick.** PvP Benchmark v0.1 connects two real Minecraft clients, equips them through RCON, and runs scripted or human duels in a closed iron arena, measuring wins, time, attacks and deaths. `--human-opponent` leaves the second client to a person; `--wait-for-human` waits for their first movement or look before starting.

See [Prior art](docs/prior-art.md) for how this relates to Mineflayer, Baritone, MineBot, Minecraft Agent Body and other work. The combination of a small player-legal movement-and-interaction body, short leases, and reproducible movement and combat benchmarks is the intended contribution.

## Current evidence

On 2026-12-31 the v0.6.0 build, using two real Minecraft clients, passed **10/10** scripted PvP rounds: 5/5 against a baseline opponent and 5/5 against a shield-strafing iron-sword opponent with the recommended iron-axe profile. The agent never died; the axe suite took 12.47–16.84 s with 4.4–17.9 health left. A same-weapon axe mirror was 2/3 and a sword-and-shield mirror 1/3, so the profile is not unbeatable. The first human match was played on 2027-01-01 (recorded below).

| PvP final suite (v0.6.0) | Rounds | Agent wins | Time | Agent health left |
| --- | ---: | ---: | ---: | ---: |
| Iron axe + shield vs iron sword + shield, both shield/strafe (`duel_axe`) | 5 | **5** | 12.47–16.84 s | 4.4–17.9 (avg 10.2) |
| Iron sword + shield vs baseline opponent (`duel_basic`) | 5 | **5** | 7.16–8.58 s | 13.8–20.0 (avg 17.5) |

Raw reports: [final axe 5/5](benchmarks/results/pvp-final-axe-v0.6.0.json), [final basic 5/5](benchmarks/results/pvp-final-basic-v0.6.0.json), [axe mirror 2/3](benchmarks/results/pvp-dev-axe-mirror-v0.6.0.json), [sword shield mirror 1/3](benchmarks/results/pvp-dev-shield-v0.6.0.json). v0.6.1 adds optional golden-apple healing; the [healing axe mirror](benchmarks/results/pvp-final-axe-heal-v0.6.1.json) was 1/3 final (2/3 in an earlier dev run, 3/6 combined), so it is a capability, not a measured advantage. Rules, two-client setup and human-opponent instructions: [docs/pvp.md](docs/pvp.md).

On 2026-12-31 the v0.5.0 build (Minecraft 26.4.1, vanilla 26.4.1 server, Fabric Loader 0.20.1) passed the fixed movement suite **9/9** (including the new one-block step-down), the combat suite **36/36** (12 scenarios × 3 repeats), and a 100 ms latency zombie trial. Every run had zero lease gaps and all safety checks true; movement had zero health lost and combat had zero deaths. Combat's lowest health was 11.32, max speed 11.28 m/s (vanilla knockback) and max step 0.564 blocks/tick. The v0.3 held-out parkour set remains 20/20.

| Movement scenario | Result | Time | Avg speed | Notes |
| --- | --- | ---: | ---: | --- |
| Gap jump 1 / 2 / 3 blocks | PASS | 4.25 / 4.35 / 4.01 s | 4.37 / 4.37 / 4.59 m/s | landed on the far platform, grounded at y=201 |
| Mixed floating platforms | PASS | 5.41 s | 5.38 m/s | four waypoints across diagonal and straight gaps |
| Flat / slalom / step-up / turnaround | PASS | 9.22 / 28.77 / 4.91 / 3.54 s | 5.22 / 4.19 / 3.73 / 2.97 m/s | original v0.1 scenarios, also 4/4 |
| One-block step-down | PASS | 2.88 s | 3.45 m/s | walked off the y=202 ledge and reached the y=201 floor; no damage |

| Combat scenario | Trials | Time | Damage taken | Lowest health |
| --- | ---: | ---: | ---: | ---: |
| Zombie / husk / spider / skeleton | 12/12 | 2.75–3.65 s | 0.0 | 20.0 |
| Zombie + spider | 3/3 | 5.11–5.85 s | 0.88–2.73 | 17.27 |
| Zombie + skeleton | 3/3 | 5.98–6.72 s | 1.38–5.02 | 14.98 |
| Zombie + skeleton + spider | 3/3 | 7.59–8.65 s | 2.64–5.40 | 14.60 |
| Creeper (fuse-swelling hit-and-run) | 3/3 | 10.73–11.26 s | 0.0 | 20.0 |
| Witch | 3/3 | 4.08–4.58 s | 0.0 | 20.0 |
| Skeleton with shield | 3/3 | 5.58–6.75 s | 1.76–3.52 | 16.48 |
| Enderman with carved pumpkin | 3/3 | 5.61–5.81 s | 4.34–8.68 | 11.32 |
| Zombie with critical-hit jumps | 3/3 | 4.14–4.33 s | 2.76–4.14 | 15.86 |

Raw reports: [movement fixed 9/9](benchmarks/results/m1-fixed-all-v0.5.0-final.json), [combat final 36/36](benchmarks/results/combat-final-v0.5.0.json), [100 ms latency](benchmarks/results/combat-dev-latency100.json). Definitions and limits: [benchmark.md](docs/benchmark.md), [combat.md](docs/combat.md), [validation.md](docs/validation.md). The optional FOV cone was checked live at 180° (30 blocks, maximum 3D angle 90°) and restored to the default 360° for the final runs.

The first combat prototype held attack without clicking and lost its zombie duel — vanilla entity attacks consume click edges — and is documented in [validation notes](docs/validation.md). A plain enderman teleports out of the floating arena; the benchmarked enderman uses a carved pumpkin.

On 2027-01-01 the user played `PvPOpponent` in a live human duel. The first axe-vs-sword test (agent axe, user sword) was rejected by the user as unfair and is not counted ([report](benchmarks/results/pvp-human-live-duel-axe-vs-sword.json)). After fixing arena lighting, the 180 s timeout, full-health start checks and allowing a moving human start, the fair mirror used an iron axe + shield for both with full iron armor. Both started at 20.0 health; the agent won in 7.69 s with 8.4 health remaining and the opponent at 0. Server log: `PvPOpponent was slain by Player30`. Report: [pvp-human-live-duel-mirror.json](benchmarks/results/pvp-human-live-duel-mirror.json). A five-round same-loadout series followed: **agent 4, user 1**, every round started at 20.0/20.0 health. Round 4 was the user win (agent died in 4.70 s with the user at 12.4 health); report: [pvp-human-live-series5.json](benchmarks/results/pvp-human-live-series5.json). This is one mirror match plus a five-round series, not a broad human baseline. Post-v0.6.1 breadth work (bow, pillars/open-sky stages, enchanted gear and potions) is summarized in [pvp-breadth.md](docs/pvp-breadth.md); it records one human win in `duel_enchanted_potions` on `pillars` (36.68 s), while axe, sword-shield, bow and tipped-bow human matches remain losses.

The v0.2 interaction checks remain recorded in [the interaction live checks](benchmarks/results/interaction-live-checks-2026-12-31.json): hotbar selection, placing a stone block (count 16→15), breaking with a diamond pickaxe while `breaking.progress` was visible, eating a golden apple while `using_item` counted down, opening a chest screen, confirming movement/look/slot changes were suspended while the screen was open, and closing it with `close_screen`.

## Quick start (players)

Requirements: Minecraft **Java Edition 26.4.1**, Fabric Loader **0.20.1 or newer**, Fabric API **0.170.1+26.4.1**, and Java 25. (Other Minecraft versions require a port; v0 targets 26.4.1 only.)

1. Build the mod (JDK 25 required):

   ```sh
   ./gradlew build
   ```

   On Windows use `gradlew.bat build`. The mod jar is written to `build/libs/`.
2. Install the PlayerBody jar **and** the matching Fabric API jar into your Minecraft `mods/` folder.
3. Launch the game with Fabric and join a world or server. PlayerBody starts a loopback-only HTTP server on `http://127.0.0.1:8734`.
4. On first run it creates:
   - `config/playerbody.properties` — enable switch, port, and sense radii;
   - `config/playerbody.token` — the bearer token for local clients. Treat it as a secret; do not commit or share it.
5. Check the link:

   ```sh
   curl http://127.0.0.1:8734/v0/health
   # {"ok":true,"name":"playerbody","version":"0.8.0","protocol":0}
   curl -H "Authorization: Bearer $(cat ~/.minecraft/config/playerbody.token)" \
        http://127.0.0.1:8734/v0/state
   ```

On Windows the config directory is `%APPDATA%\.minecraft\config` and the token file is `%APPDATA%\.minecraft\config\playerbody.token`. The config is created at `run/config/` when using the Fabric development client.

## Quick start (agent developers)

The optional TypeScript SDK has no runtime dependencies and runs directly on Node.js 26's native type stripping.

```sh
npm --prefix sdk install
npm --prefix sdk test
npm --prefix sdk run typecheck
```

Walk to a waypoint in the current world (the SDK resolves the token in `PLAYERBODY_TOKEN`, `PLAYERBODY_TOKEN_FILE`, `./run/config/playerbody.token`, or the OS Minecraft config directory):

```sh
node sdk/src/cli.ts walk-to --x 10.5 --z 14.5 --timeout-ms 30000
```

Use the client directly:

```ts
import { BodyClient, WaypointFollower } from './sdk/src/index.ts';

const body = new BodyClient(); // http://127.0.0.1:8734
const state = await body.waitForWorld({ timeoutMs: 10_000 });

const follower = new WaypointFollower({ x: 10.5, z: 14.5, stopRadius: 0.5 });
const command = follower.next(state);
if (command) await body.input(command); // send at ~20 Hz, each with a short lease
// ...
await body.stop();
```

For same-level gaps, use `ParkourFollower`. It scans the player-visible `senses.blocks`
in the target direction, jumps when it sees a landing within `maxGapJump`, and
brakes before an unjumpable edge. Set `targetY` to require a grounded arrival on the
platform:

```ts
import { ParkourFollower } from './sdk/src/index.ts';

const follower = new ParkourFollower({
  x: 12.5, z: 22, targetY: 201,
  jumpTriggerDistance: 0.7,
});
```

For melee combat, use `CombatFollower`. It selects a visible hostile entity, aims at its client-visible hitbox, approaches to melee range and sends one-tick `attack` clicks only when `attack_strength` is at least 0.95. The attack flag is released between clicks because vanilla consumes entity-attack clicks on the rising edge:

```ts
import { CombatFollower } from './sdk/src/index.ts';

const fighter = new CombatFollower({ targetPriority: ['minecraft:skeleton'] });
const command = fighter.next(state);
if (command) await body.input(command);
```

Interaction uses the same input endpoint:

```ts
// Select slot 0, aim down slightly, and hold right-click (use) for one short lease.
await body.input({ seq: 10, lease_ms: 150, select_slot: 0, look: { yaw: 0, pitch: 30 }, keys: { use: true } });
await body.input({ seq: 11, lease_ms: 150 }); // release

// Hold left-click (attack) while continuing to send state→input to break a block.
await body.input({ seq: 12, lease_ms: 250, keys: { attack: true }, look: { yaw: 0, pitch: 30 } });
```

The full wire contract is in [docs/protocol.md](docs/protocol.md); SDK usage is in [sdk/README.md](sdk/README.md).

## How it works

```text
  agent / LLM / policy                         optional SDK + controllers
        │  BodyLink v0 (HTTP + JSON, 127.0.0.1:8734, bearer token)
        ▼
  PlayerBody Fabric client mod
        ├─ observation: player state, line-of-sight blocks/entities, current lease
        ├─ ControlState: keys + short lease + one-shot look/slot/close requests
        ├─ VirtualInput → LocalPlayer movement; InteractionController → vanilla attack/use KeyMappings
        └─ vanilla client UI / hit result → observation (hotbar, using_item, breaking, screen)
```

The mod replaces the local player's `ClientInput` with a subclass of `KeyboardInput`. While a lease is active it supplies the agent's movement keys; when no lease is active, a screen is open, or the lease has expired it calls the vanilla keyboard implementation. Look is applied by setting yaw/pitch. For interaction, `InteractionController` sets the vanilla attack/use `KeyMapping` states and click events; vanilla `handleKeybinds()` then does the attack, mining, placing and item use. The screen state gates those inputs. Inputs are read and observations are built on the client thread; HTTP handlers only parse/validate JSON and coordinate through a small synchronized state object.

See [docs/design.md](docs/design.md) for the principles, threading model, security boundary and limitations.

## BodyLink v0 at a glance

- `GET /v0/health` — no auth; liveness and protocol version.
- `GET /v0/state` — player, input lease, and `senses` (visible blocks/entities).
- `POST /v0/input` — `{seq, lease_ms?, keys?, look?, select_slot?, close_screen?}`; `lease_ms` is 50–1000 ms (default 250). `keys` now includes `attack` and `use`.
- `POST /v0/stop` — clear keys and pending look/slot/close requests immediately.
- All endpoints except health require `Authorization: Bearer <token>`.
- The server binds only to `127.0.0.1`.

## Scope and honest limitations

v0.8.0 is a movement + interaction + melee/PvP + End-fight body, not a complete Minecraft agent.

- Implemented: look, forward/back/strafe, jump, sprint, sneak, leases, stop, nearby line-of-sight terrain/entities (including hitbox, Enemy status, velocity, creeper swelling, opponent shield/item use), optional FOV cone, hotbar contents and selection, attack/use, block breaking with progress, block placement, held item use, screen observation and close, TypeScript client, waypoint follower, gap-aware `ParkourFollower`, `CombatFollower` (creeper evasion, shield, critical hits, target priority, player targeting, golden-apple healing), seeded parkour courses, one-block step-down scenario, combat benchmark, two-client PvP benchmark and movement benchmark runner.
- **Not yet implemented:** potions and other consumables beyond golden apples, bow/ranged weapons, open-terrain kiting, packet-loss testing, boss fights, a broad human PvP baseline (one mirror duel is recorded), 1×1-pillar precision, variable-height parkour, water/ladder/climb traversal, obstacle avoidance or general path planning, inventory GUI operation, crafting, container management, chat, sleeping, trading, portals. See [Roadmap](docs/roadmap.md).
- The controllers are a **flat-ground / one-block-step** `WaypointFollower`, a **same-level gap** `ParkourFollower`, and a **single-target melee** `CombatFollower`. None is a general navigator; the parkour generator uses 3/5-wide landings and 5–7-block run-ups, and the combat suite uses iron gear on normal difficulty in a closed flat arena.
- Nearby terrain is filtered by client raycast and an optional configurable FOV cone (`sense_fov`, default 360° = off). There is no persistent memory model; an agent sees only the current observation.
- Velocity is the previous completed tick's displacement ×20 (blocks/s). Teleport-sized displacement is reported as zero.
- The body needs a running Minecraft client. It is not a headless protocol bot.
- This project is independent and not affiliated with Mojang Studios or Microsoft. Minecraft is a trademark of Mojang Synergies AB.

## Development and verification

```sh
./gradlew test            # Java unit tests (lease state, strict input parser, interaction state/parser)
./gradlew build           # compile, test, package the Fabric mod
npm --prefix sdk test     # SDK / follower / parkour / combat / PvP / CLI tests (67 tests)
npm --prefix sdk run typecheck
```

The local acceptance path used a vanilla 26.4.1 server with RCON on loopback and a Fabric development client launched with `-Pplayerbody.quickPlay=127.0.0.1:25565`. Benchmark setup and the optional test-server recipe are in [benchmarks/README.md](benchmarks/README.md).

## Repository map

| Path | Contents |
| --- | --- |
| `src/main/java/dev/playerbody/core/` | version-independent lease state and strict BodyLink input parser |
| `src/client/java/dev/playerbody/client/` | Fabric client mod: config, VirtualInput, InteractionController, observation builder, HTTP server |
| `src/test/java/` | Java unit tests |
| `sdk/` | TypeScript client, `WaypointFollower`, `ParkourFollower`, `CombatFollower`, `walk-to` CLI, tests |
| `benchmarks/` | Movement Benchmark v0.2, Combat Benchmark v0.1 and PvP Benchmark v0.1: scenarios, generators, RCON setup, runners, raw results |
| `docs/` | design, protocol, benchmark, combat, PvP, validation, roadmap, prior art |

## Contributing, security, license

Contributions are welcome — start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). The project is licensed under Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).

Repository: <https://github.com/tatudrag0n/playerbody>

日本語の概要は [README.ja.md](README.ja.md) にあります。
