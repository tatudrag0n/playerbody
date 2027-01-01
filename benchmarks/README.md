# Playerbody Movement Benchmark v0.2 — running it

The benchmark builds a floating arena high above the world, teleports the player to a start position, drives the agent through BodyLink, and records the result. **Use a dedicated test world.** It clears blocks in `y=201..204` over `x=-10..30, z=-10..50` and force-loads chunks; do not point it at a world you care about. v0.2 adds 1/2/3-block gap jumps, a fixed mixed floating-platform course, and deterministic seeded courses (`--random N --seed-start S`).

See [docs/benchmark.md](../docs/benchmark.md) for movement scenario definitions, metric definitions and the published results, and [docs/combat.md](../docs/combat.md) for the combat benchmark.

## Requirements

- A running PlayerBody client (Minecraft 26.4.1 + Fabric) connected to a world or server. The client needs `config/playerbody.token` (normally created automatically).
- A local Minecraft server for that client, with **RCON enabled** on loopback.
- Node.js 26 (the runner uses the SDK's native TypeScript execution).
- The SDK installed: `npm --prefix sdk install`.
- For unattended runs, set `pauseOnLostFocus:false` in the client's `options.txt`. The runner also sends `close_screen` before setup and after any preflight if the client has a stale PauseScreen open.

RCON is used **only** for deterministic arena setup and teleporting to the scenario start. All agent actions during a trial go through `POST /v0/input`; there is no RCON command in the measured loop.

## Minimal local server setup

Use the official Minecraft 26.4.1 server jar and a dedicated directory. Run it once to generate `eula.txt`; read the Minecraft EULA and set `eula=true` yourself if you agree. Then use settings like these (a complete example is in [`server.properties.example`](server.properties.example)):

```properties
online-mode=false
server-ip=127.0.0.1
server-port=25565
max-players=4
gamemode=survival
difficulty=peaceful
level-name=world
level-type=minecraft:flat
generate-structures=false
spawn-protection=0
view-distance=6
simulation-distance=4
enable-rcon=true
rcon.port=25575
rcon.password=replace-with-a-long-random-secret
broadcast-rcon-to-ops=false
white-list=false
enforce-secure-profile=false
pause-when-empty-seconds=0
```

`online-mode=false` and `white-list=false` are for a loopback-only test server. Do not expose this configuration to the network. Keep `server-ip=127.0.0.1` and RCON on loopback. The server console/RCON must be available for `/fill`, `/forceload`, `/tp`, `/difficulty`, `/time`, and `/weather`.

Launch the server with JDK 25: `java -Xms1G -Xmx2G -jar server.jar nogui`.

## Launch the client

Normal installation: launch Minecraft with the PlayerBody jar and Fabric API, join your local server, and make sure the world is loaded before running the benchmark.

Development client: run both processes from the repository. The Gradle property is optional; quoting matters in PowerShell.

```powershell
# terminal 1: server in its own directory
java -Xms1G -Xmx2G -jar server.jar nogui

# terminal 2: dev client
$env:JAVA_HOME = 'C:\path\to\jdk-25'
.\gradlew.bat runClient '-Pplayerbody.quickPlay=127.0.0.1:25565' --no-daemon --console=plain
```

```sh
# Linux/macOS equivalent
./gradlew runClient -Pplayerbody.quickPlay=127.0.0.1:25565
```

The dev client uses `run/config/playerbody.token`; the normal launcher uses `<minecraft>/config/playerbody.token`.

## Run

From the repository root, with the client connected and the server RCON ready:

```powershell
# Windows PowerShell: pass the RCON secret via a file or environment variable
$env:PLAYERBODY_RCON_PASSWORD = Get-Content .\rcon-password.txt -Raw
node benchmarks/run.ts --token-file run/config/playerbody.token --out benchmarks/results/local.json
```

```sh
# Linux/macOS: file-based option
node benchmarks/run.ts \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/local.json
```

Useful options:

| Option | Default | Meaning |
| --- | --- | --- |
| `--scenario ID[,ID...]` | all | Run a subset (`flat_sprint_48`, `slalom_6`, `step_up_plateau`, `turn_around_8`, `gap_jump_1`, `gap_jump_2`, `gap_jump_3`, `parkour_mixed_1`, `step_down_1`). |
| `--random N` | 0 | Run N deterministic seeded parkour courses instead of the fixed scenarios. IDs are `heldout_<seed>`; the same seed always produces the same course. |
| `--seed-start S` | 1 | First seed for `--random` (seeds S through S+N-1). |
| `--out PATH` | none | Write the JSON report. |
| `--url URL` | `http://127.0.0.1:8734` | BodyLink base URL. |
| `--token-file PATH` | SDK discovery | BodyLink bearer token file. |
| `--rcon-host`, `--rcon-port` | `127.0.0.1`, `25575` | RCON endpoint. |
| `--rcon-password`, `--rcon-password-file` | env `PLAYERBODY_RCON_PASSWORD` | RCON secret. Prefer file/env so it is not in shell history. |
| `--list`, `--help` | | List scenarios or show usage. |

`--rcon-password` puts the secret in process arguments; prefer `--rcon-password-file` or the environment variable. Never commit a password file; a `*.local`/`*.secret` file is a reasonable name for your own ignore rules.

The runner exits 0 only if every selected scenario passes its v0.2 gate, and 1 otherwise. Reports are overwritten at `--out`; use distinct names for runs you want to keep.

## What the runner does

Before each scenario it sends these setup commands over RCON (the arena values come from `scenarios.json`):

```text
forceload add -16 -16 47 63
difficulty peaceful
time set day
weather clear
fill 8 250 -5 12 250 -2 minecraft:stone   # safe holding pad
tp <player> 10.5 251 -3.5 0 0
fill -10 201 -10 30 204 50 minecraft:air
fill -10 200 -10 30 200 50 minecraft:stone
<scenario-specific fill commands>
tp <player> <start x> <start y> <start z> <yaw> <pitch>
```

The platform top is `y=201`; the arena is deliberately high above normal terrain. The safe pad keeps the player off the arena while the next course is cleared and built. `flat_sprint_48` needs the full 48-block straight; the other scenarios use the same floor. `step_up_plateau` adds a one-block plateau, `step_down_1` starts on a raised one-block platform and walks off its edge to the lower floor, `gap_jump_1/2/3` clear 1/2/3 blocks from the floor, and `parkour_mixed_1` replaces the floor with five floating platforms. Seeded courses are generated by `benchmarks/parkour-courses.ts` and validated along the centre-to-centre jump line before use; their platforms are 3 or 5 wide, 5–7 long, with 1–3 block gaps and centre shifts up to 2 blocks.

It then waits for two stable state samples at the start, starts the clock, and loops: `GET /v0/state` → `WaypointFollower.next()` or `ParkourFollower.next()` → `POST /v0/input` every 50 ms until the waypoint is reached or the scenario timeout expires. Waypoint arrival is horizontal; parkour arrival additionally requires `on_ground` and the configured `targetY` (201). For a parkour chain, intermediate waypoints use pass-through braking (`brakeDeceleration:1000`) and the final waypoint uses normal braking; the parkour policy uses a 1080°/s turn rate.

The parkour follower scans only `senses.blocks` in the direction of the current waypoint. It jumps when the edge is within `jumpTriggerDistance` (0.7 in the benchmark), a landing is visible within 4.5 blocks, the measured gap is within `maxGapJump` (3.0 plus two probe steps of grid tolerance), and speed is at least 3.5 blocks/s. If the player falls more than 1.0 block below the start level, the runner records `reason: "fell"`, teleports to the safe pad, and fails the scenario instead of letting the player die.

## Output

The report contains, per scenario: pass/fail, success/reason, individual checks, metrics (including `min_y` and `stayed_on_course`), waypoint arrival times, start/end state summaries, settled position, and the generated course geometry for seeded runs. The full metric definitions are in [docs/benchmark.md](../docs/benchmark.md). A result file is data, not a guarantee: report the hardware, versions, controller parameters and run count with it.

## Safety and cleanup

- Use a disposable world. The arena commands delete blocks in the cleared box and add a stone platform at y=200.
- The force-loaded chunks remain loaded until `forceload remove -16 -16 47 63` (or world edit).
- Stop the server after the run; do not leave RCON exposed beyond loopback.
- The benchmark's sanity checks catch teleport-sized steps and speed beyond plausible vanilla values (the gate is 10.5 m/s to accommodate vanilla sprint-jump; observed sprint-jump speed is about 9.6 m/s). They are sanity checks, not a proof of fair play.

## Combat benchmark (v0.1)

`combat.ts` runs melee mob fights in a closed 17×17 stone arena built at `y=201`, using normal difficulty, midnight, an iron sword and full iron armor. It is a separate runner from the movement benchmark and uses `combat-scenarios.json`.

```sh
node benchmarks/combat.ts --list
node benchmarks/combat.ts --scenario zombie_1v1 \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/combat.json
node benchmarks/combat.ts --repeat 3 \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/combat-final.json
```

Options: `--scenario ID[,ID...]`, `--repeat N` (1–20), `--latency-ms N` (0–1000 artificial state→input delay), `--out`, `--url`, `--token-file`, `--rcon-host`, `--rcon-port`, `--rcon-password`, `--rcon-password-file`, `--list`, `--help`. The default scenarios are `zombie_1v1`, `husk_1v1`, `spider_1v1`, `skeleton_1v1`, `zombie_spider_2v1`, `zombie_skeleton_2v1`, `zombie_skeleton_spider_3v1`, `creeper_1v1`, `witch_1v1`, `skeleton_shield_1v1`, `enderman_pumpkin_1v1`, and `zombie_critical_1v1`. Scenarios may override `helmet` and `offhand` (for the carved-pumpkin and shield cases).

Before each trial the runner:

- sets 26.4.1 gamerules (`spawn_mobs false`, `spawn_monsters false`, `advance_time false`, `mob_griefing false`, `keep_inventory true`, `immediate_respawn true`), difficulty normal and midnight;
- rebuilds the closed arena, teleports the player to `(10.5, 201, -5.5)`, clears effects and inventory, heals, and gives the iron loadout (plus any scenario-specific helmet/off-hand item);
- resets the `pbcombat_deaths` death-count scoreboard, kills non-player entities, and summons the scenario's tagged mobs;
- loops `GET /v0/state` → `CombatFollower.next()` → `POST /v0/input` every 50 ms. RCON is used inside the loop only to confirm that no `pbcombat` mob remains and to read the death count; it is never used to choose or send an agent action;
- calls `POST /v0/stop` and records time, damage, attack clicks, target switches, path, speed, step size and lease gaps. A trial passes only when the mobs are dead, the player survived, the time target is met, and all safety checks are true.

The combat arena/loadout is fixed (normal difficulty, iron gear, closed flat room) with scenario-specific pumpkin or shield options. Creeper fuse evasion, carved-pumpkin enderman, shield, witch and critical-hit scenarios are included; potions, bow/ranged weapons, open-terrain kiting, packet loss, bosses and PvP are not tested. See [docs/combat.md](../docs/combat.md) for the full definitions and limitations.

## PvP benchmark (v0.1, v0.6.0)

`pvp.ts` runs a duel between two real Minecraft clients. The agent uses BodyLink on `127.0.0.1:8734`; the opponent uses a second BodyLink on `127.0.0.1:8735` with a different username. Both clients need the same mod build. The runner builds a 27×27 arena, teleports both players, equips both through RCON, and then drives one or both clients at 20 Hz. It never uses RCON to choose an action. Death is confirmed by player health and the `pbpvp_deaths` death-count scoreboard.

```sh
node benchmarks/pvp.ts --list
node benchmarks/pvp.ts --scenario duel_axe --rounds 5 --scripted-opponent \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/pvp-final-axe.json

# the second client is played by a person; only the agent is driven
node benchmarks/pvp.ts --scenario duel_axe --rounds 1 --human-opponent \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt
```

Options: `--agent-url`, `--opponent-url`, `--token-file`, `--opponent-token-file`, `--scenario`, `--rounds` (1–20), `--human-opponent`, `--scripted-opponent`, `--wait-for-human`, `--ready-timeout-ms` (1000–3600000), `--out`, the RCON options, `--list`, `--help`. Scripted mode requires `--scripted-opponent`; without it the runner refuses to control the opponent client. With `--wait-for-human`, the human match waits for the opponent to move or look before starting. Scenarios live in `pvp-scenarios.json`; `duel_axe` is the recommended profile (agent iron axe + shield vs iron sword + shield, both strafe and shield between attacks). `duel_basic` is the baseline-opponent check, and `duel_shield`, `duel_axe_mirror`, `duel_axe_crit`, `duel_axe_no_strafe` and `duel_axe_heal` are comparison profiles. `duel_axe_heal` gives both players three golden apples and sets `healBelow: 8`; the loadout JSON supports `goldenApples` in `agentLoadout`/`opponentLoadout`.

### Two-client setup used for validation

1. Start the local test server and the first dev client on BodyLink port 8734 as usual.
2. Make a second game directory, `run-pvp2/`, with `config/playerbody.properties` containing `enabled=true`, `port=8735`, the same sense settings as the first client, and a copy of the same token in `config/playerbody.token`. Copy `run/options.txt` (in particular `pauseOnLostFocus:false`) into it.
3. Start a second Fabric dev client with the same build, `--gameDir run-pvp2`, `--username PvPOpponent` and a distinct UUID. During validation the second client was launched directly with the Loom client argfile and `net.fabricmc.devlaunchinjector.Main`, overriding `--gameDir`, `--username`, `--uuid` and keeping `--quickPlayMultiplayer 127.0.0.1:25565`; the first client was the normal `gradlew runClient -Pplayerbody.quickPlay=127.0.0.1:25565`. Both reported `version:"0.6.0"` from `/v0/health`.
4. The runner closes both pause screens, builds the arena, and gives both players gear. The second client is then either driven by the same SDK or left to the human with `--human-opponent`.

Final v0.6.0 reports: [`pvp-final-axe-v0.6.0.json`](results/pvp-final-axe-v0.6.0.json) (5/5) and [`pvp-final-basic-v0.6.0.json`](results/pvp-final-basic-v0.6.0.json) (5/5). The recommended axe profile is not unbeatable: the axe mirror was 2/3 and the sword shield mirror 1/3. See [docs/pvp.md](../docs/pvp.md) for rules and limits.

## Interaction checks

The v0.2.0 interaction checks (hotbar selection, placement, breaking progress, item use, screen gating/close, lease expiry releasing attack) are recorded in [docs/validation.md](../docs/validation.md) with the summary in [`results/interaction-live-checks-2026-12-31.json`](results/interaction-live-checks-2026-12-31.json). They were scripted HTTP calls and are not yet a committed automated runner.
