# PlayerBody

**Give an agent a body, not a cheat menu.**

PlayerBody is an open-source **native body for Minecraft Java Edition agents**. An external agent sees a player-centric observation and drives the same inputs a player has: look, walk, sprint, jump, sneak. No teleport, no noclip, no server plugin, no world edits. The body is a Fabric client mod; the brain stays outside the game and speaks **BodyLink v0** over loopback HTTP.

> **Status: v0.1.0 developer preview (Minecraft Java 26.4.1).** The body, lease safety, TypeScript SDK, waypoint controller, and a reproducible four-scenario movement benchmark are implemented and were exercised on a live vanilla server. This is a foundation for player-level movement, not a claim that the agent already plays like a person. See [Current evidence](#current-evidence) and [Roadmap](docs/roadmap.md).

![PlayerBody icon](src/main/resources/assets/playerbody/icon.png)

## Why another Minecraft agent project?

PlayerBody is deliberately narrow and measurable.

- **Native, not screen-scraping.** The Fabric client installs a `VirtualInput` into the local player. Vanilla `LocalPlayer` physics, collisions and the normal client→server packets do the rest. The server sees an ordinary player.
- **Player-legal, not privileged.** The body never sets position, velocity, block state, game mode, or server-side state. `look` sets the player's yaw/pitch (the same result as moving the mouse); movement comes from the keyboard inputs.
- **Senses are local and bounded.** Nearby blocks and entities are collected in the client and filtered by the client's own line-of-sight raycast. No server query, ore map, chest contents, or hidden entity list is exposed.
- **Leased control.** Every input command expires. If an agent stalls or crashes, vanilla keyboard control returns automatically. There is also an explicit stop endpoint.
- **A movement yardstick.** The included benchmark measures flat speed, slalom turning, a one-block step-up, and a 180° turnaround, with explicit anti-cheat-style sanity checks (speed and step size).

See [Prior art](docs/prior-art.md) for how this relates to Mineflayer, Baritone, MineBot, Minecraft Agent Body and other work. The combination of a small player-legal movement body, short leases, and a reproducible movement benchmark is the intended contribution.

## Current evidence

Two consecutive full acceptance runs on 2026-12-31 (Minecraft 26.4.1, vanilla 26.4.1 server, Fabric Loader 0.20.1) passed 4/4 each. Run 1 produced:

| Scenario | Result | Time | Avg speed | Notes |
| --- | --- | ---: | ---: | --- |
| Flat sprint, 48 blocks | PASS | 9.39 s | 5.13 m/s | 0.914× vanilla sprint speed; 48.19 m path; settled 0.21 m from target |
| Six-gate slalom | PASS | 27.84 s | 4.24 m/s | 118.15 m path; 0.965 path efficiency; settled within radius |
| One-block plateau | PASS | 4.79 s | 3.86 m/s | exactly one jump input; finished on top at y=202; no damage |
| 180° turnaround + return | PASS | 2.83 s | 3.32 m/s | 9.38 m path; settled 0.44 m from target |

All four passed the provisional v0.1 gate: zero lease gaps, zero health lost, max step 0.281 blocks/tick, max speed 5.612 m/s. See [the raw report](benchmarks/results/local-2026-12-31.json), [validation notes](docs/validation.md), and [benchmark definitions](docs/benchmark.md). These are single-machine developer-preview numbers, not a human-baseline study.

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
   # {"ok":true,"name":"playerbody","version":"0.1.0","protocol":0}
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

The full wire contract is in [docs/protocol.md](docs/protocol.md); SDK usage is in [sdk/README.md](sdk/README.md).

## How it works

```text
  agent / LLM / policy                         optional SDK + controllers
        │  BodyLink v0 (HTTP + JSON, 127.0.0.1:8734, bearer token)
        ▼
  PlayerBody Fabric client mod
        ├─ observation: player state, line-of-sight blocks/entities, current lease
        ├─ ControlState: keys + short lease + one-shot look request
        └─ VirtualInput (extends KeyboardInput) → LocalPlayer → vanilla server
```

The mod replaces the local player's `ClientInput` with a subclass of `KeyboardInput`. While a lease is active it supplies the agent's seven keys; when no lease is active or the lease has expired it calls the vanilla keyboard implementation. Look is applied by setting yaw/pitch. Inputs are read and observations are built on the client thread; HTTP handlers only parse/validate JSON and coordinate through a small synchronized state object.

See [docs/design.md](docs/design.md) for the principles, threading model, security boundary and limitations.

## BodyLink v0 at a glance

- `GET /v0/health` — no auth; liveness and protocol version.
- `GET /v0/state` — player, input lease, and `senses` (visible blocks/entities).
- `POST /v0/input` — `{seq, lease_ms?, keys?, look?}`; `lease_ms` is 50–1000 ms (default 250).
- `POST /v0/stop` — clear keys and any pending look immediately.
- All endpoints except health require `Authorization: Bearer <token>`.
- The server binds only to `127.0.0.1`.

## Scope and honest limitations

v0.1 is a movement body, not a complete Minecraft agent.

- Implemented: look, forward/back/strafe, jump, sprint, sneak, leases, stop, nearby line-of-sight terrain/entities, selected hotbar item, TypeScript client, waypoint follower (yaw-limited steering, braking, jump on horizontal collision), benchmark runner.
- **Not yet implemented:** gap/parkour jumping, water/ladder/climb traversal, obstacle avoidance or general path planning, combat, mining, placing, crafting, using items, containers, chat, sleeping, trading, portals. See [Roadmap](docs/roadmap.md).
- The follower is a **flat-ground / one-block-step** controller. It is not a general navigator.
- Nearby terrain is filtered by client raycast, but it is not FOV-limited: the body can report a block behind the player if the ray is unobstructed. There is no persistent memory model; an agent sees only the current observation.
- Velocity is the previous completed tick's displacement ×20 (blocks/s). Teleport-sized displacement is reported as zero.
- The body needs a running Minecraft client. It is not a headless protocol bot.
- This project is independent and not affiliated with Mojang Studios or Microsoft. Minecraft is a trademark of Mojang Synergies AB.

## Development and verification

```sh
./gradlew test            # Java unit tests (lease state, strict input parser)
./gradlew build           # compile, test, package the Fabric mod
npm --prefix sdk test     # SDK / follower / CLI tests (32 tests)
npm --prefix sdk run typecheck
```

The local acceptance path used a vanilla 26.4.1 server with RCON on loopback and a Fabric development client launched with `-Pplayerbody.quickPlay=127.0.0.1:25565`. Benchmark setup and the optional test-server recipe are in [benchmarks/README.md](benchmarks/README.md).

## Repository map

| Path | Contents |
| --- | --- |
| `src/main/java/dev/playerbody/core/` | version-independent lease state and strict BodyLink input parser |
| `src/client/java/dev/playerbody/client/` | Fabric client mod: config, VirtualInput, observation builder, HTTP server |
| `src/test/java/` | Java unit tests |
| `sdk/` | TypeScript client, `WaypointFollower`, `walk-to` CLI, tests |
| `benchmarks/` | Movement Benchmark v0.1: scenarios, RCON setup helper, runner, raw result |
| `docs/` | design, protocol, benchmark, validation, roadmap, prior art |

## Contributing, security, license

Contributions are welcome — start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). The project is licensed under Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).

日本語の概要は [README.ja.md](README.ja.md) にあります。
