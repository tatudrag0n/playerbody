# Playerbody Movement Benchmark — running it

The benchmark builds a floating arena high above the world, teleports the player to a start position, drives the agent through BodyLink, and records the result. **Use a dedicated test world.** It clears blocks in `y=201..204` over `x=-10..30, z=-10..50` and force-loads chunks; do not point it at a world you care about.

See [docs/benchmark.md](../docs/benchmark.md) for scenario definitions, metric definitions and the published results.

## Requirements

- A running PlayerBody client (Minecraft 26.4.1 + Fabric) connected to a world or server. The client needs `config/playerbody.token` (normally created automatically).
- A local Minecraft server for that client, with **RCON enabled** on loopback.
- Node.js 26 (the runner uses the SDK's native TypeScript execution).
- The SDK installed: `npm --prefix sdk install`.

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
| `--scenario ID[,ID...]` | all | Run a subset (`flat_sprint_48`, `slalom_6`, `step_up_plateau`, `turn_around_8`). |
| `--out PATH` | none | Write the JSON report. |
| `--url URL` | `http://127.0.0.1:8734` | BodyLink base URL. |
| `--token-file PATH` | SDK discovery | BodyLink bearer token file. |
| `--rcon-host`, `--rcon-port` | `127.0.0.1`, `25575` | RCON endpoint. |
| `--rcon-password`, `--rcon-password-file` | env `PLAYERBODY_RCON_PASSWORD` | RCON secret. Prefer file/env so it is not in shell history. |
| `--list`, `--help` | | List scenarios or show usage. |

`--rcon-password` puts the secret in process arguments; prefer `--rcon-password-file` or the environment variable. Never commit a password file; a `*.local`/`*.secret` file is a reasonable name for your own ignore rules.

The runner exits 0 only if every selected scenario passes its v0.1 gate, and 1 otherwise. Reports are overwritten at `--out`; use distinct names for runs you want to keep.

## What the runner does

Before each scenario it sends these setup commands over RCON (the arena values come from `scenarios.json`):

```text
forceload add -16 -16 47 63
difficulty peaceful
time set day
weather clear
fill -10 201 -10 30 204 50 minecraft:air
fill -10 200 -10 30 200 50 minecraft:stone
<scenario-specific fill commands>
tp <player> <start x> <start y> <start z> <yaw> <pitch>
```

The platform top is `y=201`; the arena is deliberately high above normal terrain. `flat_sprint_48` needs the full 48-block straight; the other scenarios use the same floor. For `step_up_plateau` the runner adds `fill 2 201 5 18 201 15 minecraft:stone` before teleporting.

It then waits for two stable state samples at the start, starts the clock, and loops: `GET /v0/state` → `WaypointFollower.next()` → `POST /v0/input` every 50 ms until the waypoint is reached or the scenario timeout expires. On exit it calls `POST /v0/stop` and waits 400 ms before recording the settled distance.

## Output

The report contains, per scenario: pass/fail, success/reason, individual checks, metrics, waypoint arrival times, start/end state summaries and settled position. The full metric definitions are in [docs/benchmark.md](../docs/benchmark.md). A result file is data, not a guarantee: report the hardware, versions, controller parameters and run count with it.

## Safety and cleanup

- Use a disposable world. The arena commands delete blocks in the cleared box and add a stone platform at y=200.
- The force-loaded chunks remain loaded until `forceload remove -16 -16 47 63` (or world edit).
- Stop the server after the run; do not leave RCON exposed beyond loopback.
- The benchmark's anti-cheat sanity checks catch teleport-sized steps and speed beyond plausible vanilla values; they are sanity checks, not a proof of fair play.

## Interaction checks

The v0.2.0 interaction checks (hotbar selection, placement, breaking progress, item use, screen gating/close, lease expiry releasing attack) are recorded in [docs/validation.md](../docs/validation.md) with the summary in [`results/interaction-live-checks-2026-12-31.json`](results/interaction-live-checks-2026-12-31.json). They were scripted HTTP calls and are not yet a committed automated runner.
