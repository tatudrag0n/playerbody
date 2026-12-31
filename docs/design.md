# Design: a native body for Minecraft agents

## Goal

Give an AI agent a **body** in Minecraft Java Edition that is native to the game and legal for a player, so that movement research and agent engineering can be measured against a real player's action space. The north star is **player-level movement**: an agent should get through the same spaces, at comparable reliability and speed, using only what a player can perceive and do.

PlayerBody is not an AI model, not a bot framework, not a server plugin, and not a cheat client. It is the thin, inspectable layer between a brain and one Minecraft player.

## Principles

1. **Player-legal actuation.** The body may set the player's look direction and the seven held keys. It never writes position, velocity, block state, game mode, inventory, or server state. On the wire it is an ordinary Fabric client. Movement happens through `LocalPlayer`'s own tick.
2. **Player-proximate observation.** Observations are produced locally on the client: own state, the selected item, nearby blocks and entities that survive a client-side line-of-sight raycast, and the current hit result. No server queries, no hidden inventories, no ore maps. The current version is bounded and line-of-sight filtered, not a perfect model of human vision; see Limitations.
3. **Short leases, human fallback.** Control is borrowed for 50–1000 ms at a time. If the agent stops, the lease expires and vanilla keyboard input resumes. A human at the keyboard can always take over by waiting out the lease or calling stop.
4. **Thin body, external brain.** No LLM, API key, prompt, or policy is embedded in the mod. Any language or controller can speak BodyLink v0; the included TypeScript SDK is optional convenience.
5. **Measurable mobility.** A movement claim needs a task, a world setup, a controller, raw observations, and failure criteria. `benchmarks/` is part of the product, not an afterthought.
6. **Local by default.** HTTP binds to `127.0.0.1` only. A bearer token is generated locally. No network exposure, no CORS, no telemetry.

## Architecture

```text
 external agent / policy
        │   GET state  →  observation
        │   POST input →  keys + look + lease
        ▼
 PlayerBody Fabric client mod
   BodyServer (HTTP, JSON, auth, validation)
        │                         │
        │ client.submit(...)      │ ControlState (synchronized)
        ▼                         ▼
   ObservationBuilder ← client tick → VirtualInput
        │                                  │
        └──── ClientLevel / LocalPlayer ───┘
                        │
                        ▼
                  vanilla server
```

### Components

| Component | Side | Responsibility |
| --- | --- | --- |
| `BodyConfig` | client | Loads `config/playerbody.properties`; creates/loads the token |
| `BodyServer` | client, HTTP threads | Routes `/v0/*`, authenticates, validates, enforces body limit, returns JSON |
| `InputCommandParser` | common | Strict parsing of input JSON; unknown fields fail |
| `ControlState` | common | Lease, held keys, one-shot look request; thread-safe |
| `VirtualInput` | client | `KeyboardInput` subclass; supplies agent keys while active, otherwise calls `super.tick()` |
| `ObservationBuilder` | client thread | Builds player state, visibility-filtered blocks/entities, hit result |
| `PlayerBodyClient` | client thread | Starts the server; attaches/detaches per world; installs VirtualInput; applies look |
| `sdk/` | Node | `BodyClient`, token resolution, `WaypointFollower`, `walkTo`, CLI |
| `benchmarks/` | Node + RCON | Deterministic arena setup, scenario runner, metrics, raw report |

## Why a Fabric client mod?

Three broad ways exist to put an agent in Minecraft Java:

- **Protocol bot** (for example Mineflayer): headless and easy to run many agents, but the client physics, collision and prediction are reimplemented and must track each Minecraft version. It is a separate implementation of a player, not the player client.
- **In-client pathfinding library** (for example Baritone): strong movement, but it is a high-level planner with its own world model, not a small player-input body; its internal knowledge and action granularity are not the player's.
- **Fabric client mod**: the game's own `LocalPlayer` handles movement, collisions, packets and server compatibility. The agent can be held to exactly the player's action space, while a small socket API stays language-neutral.

PlayerBody chooses the third for the v0 native body. It does not need a mixin: `LocalPlayer.input` is a public `ClientInput`, and `VirtualInput` replaces it with a `KeyboardInput` subclass. That keeps the integration small and makes the human-fallback path explicit. A protocol adapter could be added later behind the same BodyLink contract.

The mod targets Minecraft **26.4.1** with Fabric Loader 0.20.1 and Fabric API 0.170.1+26.4.1. Minecraft 26.1+ is unobfuscated and requires Java 25; the code uses official names and compiles with `--release 25`.

## Control path

On every client tick:

1. `PlayerBodyClient` notices the local player/world, clears any state from the previous world, marks the state in-world, and installs `VirtualInput` if needed.
2. It consumes at most one pending absolute look request and writes `yaw`, `pitch`, head yaw and body yaw on the player. Look is not a held value.
3. `LocalPlayer` ticks `input`. If a lease is active, `VirtualInput.tick()` sets `keyPresses` to the seven agent booleans and sets the normalized movement vector exactly as `KeyboardInput` does for those keys. Otherwise it calls `KeyboardInput.tick()`, which reads the real keyboard.
4. The vanilla movement code and network code do the rest. No movement packet is fabricated and no position is assigned by PlayerBody.

Held-key state is replaced wholesale by each accepted input. Opposite directions cancel. Jump is a held flag; holding it lets vanilla jump again on landing, so controllers generally pulse it. Sprint uses the vanilla sprint input flag.

### Lease state machine

```text
            enterWorld()
  no world ──────────────► in world, inactive
                                │ accept(seq, keys, lease_ms)
                                ▼
                          in world, active ── accept(...) renews/extends
                                │ now >= expiry, or stop(), or leaveWorld()
                                ▼
                          inactive / no world
```

- `expiresAt = now + lease_ms`; `lease_ms` is 50..1000, default 250.
- `active` is computed at read time, so no background timer is needed. An expired lease reports neutral keys and cannot apply a pending look.
- A new world/player never inherits keys or a look request from the old one. Leaving a world clears everything.
- `stop()` clears keys and pending look immediately. It does not disconnect the player.
- An agent should send state→input at about 20 Hz with a lease of roughly 250 ms, leaving room for scheduling jitter.

## Observation path

`GET /v0/state` calls `Minecraft.submit(() -> observationBuilder.build(control))` and waits up to 2 s. The observation is therefore built on the client thread. HTTP worker threads never read `ClientLevel` or `LocalPlayer` directly.

The state contains the local player, the lease state, and the senses object described in [protocol.md](protocol.md). Blocks come from a bounded box around the player's block position. Each non-air block is kept only if the ray from the player's eye to its centre is unobstructed (a `ClipContext.Block.OUTLINE` raycast). Entities are alive, non-invisible, non-self entities inside `entity_radius`, similarly raycast-filtered from eye to eye, sorted by distance and capped. `looking_at` is the game's current `hitResult`.

These filters mean the body does not get an ore map or entities through walls. They do **not** yet model human FOV, attention, occlusion memory, or the difference between seeing a block and knowing its state. A player could turn to see a block behind them; the current observation may include it without turning if the ray is clear. Treat v0 as a bounded, line-of-sight sensory layer, not a cognitive model.

`velocity` is deliberately not `getDeltaMovement()`: in 26.4 that field no longer equals the local player's actual movement. PlayerBody exposes the previous completed tick's displacement from `getKnownSpeed()` ×20, in blocks/second. Teleport-sized displacement is reported as zero so a server teleport cannot look like 300 m/s of locomotion or confuse braking.

## Threading

| Thread | Work |
| --- | --- |
| Render/client thread | player tick, VirtualInput, look application, observation building, world attach/detach |
| Virtual HTTP threads (`newVirtualThreadPerTaskExecutor`) | accept, auth, JSON parsing, state coordination, response |

`ControlState` is synchronized. `accept` and `stop` can be called from HTTP threads; `keysForTick`, `takePendingLook` and `snapshot` from the client thread. No Minecraft object is touched from HTTP threads. The only blocking interaction is the client-thread state call with a 2 s timeout.

## Safety and threat model

- The HTTP server always binds `127.0.0.1`. It is not configurable to bind elsewhere.
- All non-health endpoints require a per-install random bearer token stored in `config/playerbody.token` (owner read/write on POSIX). The token is compared in constant time and is not logged. Treat the token as a local secret: any process running as the same user may be able to read it.
- No `Access-Control-Allow-Origin` is sent and JSON POSTs require a non-simple content type, which limits accidental browser cross-origin calls. The token remains the real gate.
- Requests larger than 4096 bytes are rejected. Unknown JSON fields are rejected. Leases are bounded.
- A port bind failure is logged and disables the link; it does not crash Minecraft. The game's own controls remain available.
- If the agent process dies, the lease expires. A human does not need to press a special key.
- The body cannot undo a server-side effect once sent (for example walking into lava); it is a body, not a policy sandbox. Use a disposable world until higher-level safety exists.
- The mod is not a security boundary against a malicious local user, a malicious server, or a compromised Minecraft client.

## What “player-level” will mean

Player-level is not “the movement looks human.” For this project it means:

- **Success parity:** complete the same mobility tasks as a competent human, without privileged state or actions.
- **Speed parity:** e.g. flat sprint within a small margin of vanilla sprint, and no obviously superhuman acceleration or displacement.
- **Robustness:** recover from collisions, turns, gaps, drops, water and server latency without resetting the world.
- **Generalization:** succeed on held-out terrain, not a memorized benchmark arena.

v0.1 measures the first slice: flat sprint, a six-gate slalom, a one-block step-up, and a 180° turnaround. It is a regression gate and a foundation for harder tiers, not a full player-level evaluation. See [benchmark.md](benchmark.md).

## Known limitations and next design questions

- **No gap/parkour controller.** `WaypointFollower` jumps only when already colliding horizontally. It does not detect missing ground or plan landing points.
- **No general navigation.** Straight-line waypoints, no obstacle map, no path search, no memory, no doors, no water/ladders/portals.
- **Discrete keys.** No analog movement or mouse deltas. Players are also discrete, so this is fine for parity, but a continuous controller may need to choose its own input smoothing.
- **FOV and memory.** Current senses are line-of-sight filtered but not FOV-limited and have no memory. A future “perception” layer should add field-of-view/attention, remembered blocks, and uncertainty.
- **No visual stream.** The body exposes structured senses only. A first-person frame (opt-in, not the sole sense) is a possible optional extension.
- **Tick alignment.** Commands are applied at the next client tick; latency and scheduling jitter are visible. Leases cover them; future controllers should account for tick boundaries.
- **Screens and menus.** Agent input is not yet suppressed while a client screen (inventory, chat, pause) is open. The lease still bounds it, but a future iteration should mirror the player's menu semantics.
- **Other actions.** Use/attack/place/dig/inventory/chat are intentionally absent. They need their own safety and observation design.
- **Anti-cheat and servers.** The server sees normal vanilla movement and rotation. Some servers may treat very fast rotation or automated input as suspicious; that is a policy question for the operator.
- **Version portability.** Only Minecraft 26.4.1 is supported in v0. Minecraft is unobfuscated now, which should make ports less painful, but API changes still require work.

## Extension points

1. Add new low-level actions to `InputCommandParser` and `VirtualInput`/`PlayerBodyClient` (for example use/attack with an edge-triggered press, hotbar slot changes). Keep them player-legal and observable.
2. Add higher-level controllers in the SDK (gap jump, obstacle-aware waypoint navigation, fall avoidance, water escape). Keep them outside the body so different policies can compete on the same benchmark.
3. Add optional perceptual layers (FOV, memory, first-person frame) without granting hidden world access.
4. Add a protocol adapter later behind BodyLink if headless deployment becomes important; it can be compared against this native client baseline.
5. Expand the benchmark with human baselines, randomized worlds, latency injection and held-out courses.
