# Design: a native body for Minecraft agents

## Goal

Give an AI agent a **body** in Minecraft Java Edition that is native to the game and legal for a player, so that movement and interaction research can be measured against a real player's action space. The north star is **player-level play**: an agent should get through the same spaces and perform the same ordinary actions at comparable reliability, using only what a player can perceive and do.

PlayerBody is not an AI model, not a bot framework, not a server plugin, and not a cheat client. It is the thin, inspectable layer between a brain and one Minecraft player.

## Principles

1. **Player-legal actuation.** The body may set the player's look direction, the seven movement keys, the left/right mouse buttons (`attack`/`use`), a hotbar slot, and close the current client screen. It never writes position, velocity, block state, game mode, item stacks, or server state. On the wire it is an ordinary Fabric client. Movement happens through `LocalPlayer`'s own tick; interaction goes through vanilla's own `KeyMapping` handlers.
2. **Player-proximate observation.** Observations are produced locally on the client: own state, hotbar contents, selected/off-hand items, nearby blocks and entities that survive a client-side line-of-sight raycast, the current hit result, use/breaking feedback and screen state. No server queries, no hidden inventories, no ore maps. The current version is bounded and line-of-sight filtered, not a perfect model of human vision; see Limitations.
3. **Short leases, human fallback.** Control is borrowed for 50–1000 ms at a time. If the agent stops, the lease expires and vanilla keyboard/mouse input resumes. A human at the keyboard can always take over by waiting out the lease or calling stop.
4. **Thin body, external brain.** No LLM, API key, prompt, or policy is embedded in the mod. Any language or controller can speak BodyLink v0; the included TypeScript SDK is optional convenience.
5. **Measurable mobility.** A movement claim needs a task, a world setup, a controller, raw observations, and failure criteria. `benchmarks/` is part of the product, not an afterthought.
6. **Local by default.** HTTP binds to `127.0.0.1` only. A bearer token is generated locally. No network exposure, no CORS, no telemetry.

## Architecture

```text
 external agent / policy
        │   GET state  →  observation
        │   POST input →  keys + look + slot + close + lease
        ▼
 PlayerBody Fabric client mod
   BodyServer (HTTP, JSON, auth, validation)
        │                         │
        │ client.submit(...)      │ ControlState (synchronized)
        ▼                         ▼
   ObservationBuilder ← client tick → VirtualInput / InteractionController
        │                                  │
        └──── ClientLevel / LocalPlayer ───┘
                        │  vanilla handleKeybinds → KeyMapping
                        ▼
                  vanilla server
```

### Components

| Component | Side | Responsibility |
| --- | --- | --- |
| `BodyConfig` | client | Loads `config/playerbody.properties`; creates/loads the token |
| `BodyServer` | client, HTTP threads | Routes `/v0/*`, authenticates, validates, enforces body limit, returns JSON |
| `InputCommandParser` | common | Strict parsing of input JSON; unknown fields fail |
| `ControlState` | common | Lease, held keys, one-shot look/slot/close requests; thread-safe |
| `VirtualInput` | client | `KeyboardInput` subclass; supplies movement keys while active and no screen is open, otherwise calls `super.tick()` |
| `InteractionController` | client | Drives vanilla attack/use `KeyMapping` state and click events from leased flags; releases them on expiry/screen/world leave |
| `ObservationBuilder` | client thread | Builds player state, hotbar, use/breaking feedback, screen, visibility-filtered blocks/entities, hit result |
| `PlayerBodyClient` | client thread | Starts the server; attaches/detaches per world; applies one-shot requests; refreshes hit result; ticks VirtualInput/InteractionController |
| `sdk/` | Node | `BodyClient`, token resolution, `WaypointFollower`, `ParkourFollower`, `walkTo`, CLI |
| `benchmarks/` | Node + RCON | Deterministic arena setup, scenario runner, metrics, raw report |

## Why a Fabric client mod?

Three broad ways exist to put an agent in Minecraft Java:

- **Protocol bot** (for example Mineflayer): headless and easy to run many agents, but the client physics, collision and prediction are reimplemented and must track each Minecraft version. It is a separate implementation of a player, not the player client.
- **In-client pathfinding library** (for example Baritone): strong movement, but it is a high-level planner with its own world model, not a small player-input body; its internal knowledge and action granularity are not the player's.
- **Fabric client mod**: the game's own `LocalPlayer` handles movement, collisions, packets and server compatibility. The agent can be held to exactly the player's action space, while a small socket API stays language-neutral.

PlayerBody chooses the third for the v0 native body. It does not need a mixin: `LocalPlayer.input` is a public `ClientInput`, and `VirtualInput` replaces it with a `KeyboardInput` subclass. For interaction, a small class tweaker makes the vanilla `KeyMapping.clickCount` field, the `Minecraft.pick(float)` hit-result refresh, and `MultiPlayerGameMode` breaking progress accessible. That keeps the integration small and makes the human-fallback path explicit. A protocol adapter could be added later behind the same BodyLink contract.

The mod targets Minecraft **26.4.1** with Fabric Loader 0.20.1 and Fabric API 0.170.1+26.4.1. Minecraft 26.1+ is unobfuscated and requires Java 25; the code uses official names and compiles with `--release 25`.

## Control path

On every client tick:

1. `PlayerBodyClient` notices the local player/world, clears any state from the previous world, marks the state in-world, and installs `VirtualInput` if needed.
2. It consumes at most one pending screen-close request and closes the screen if one is open. It computes `screen_open`.
3. It consumes at most one pending absolute look request and hotbar selection, and applies them only while no screen is open. Look writes `yaw`, `pitch`, head yaw and body yaw; look is not a held value. The hotbar selection uses the vanilla inventory slot.
4. It refreshes the crosshair hit result with `Minecraft.pick(1.0F)` while no screen is open, so interaction does not use a stale target when rendering is throttled in a background window.
5. `InteractionController` sets the vanilla attack/use `KeyMapping` down states and injects one click event on a rising edge (while a lease is active and no screen is open). Vanilla `Minecraft.handleKeybinds()` then does attack, block breaking, placement, item use and their cooldowns. When the lease ends or a screen opens, the controller releases the agent-owned mapping state and click counts.
6. `LocalPlayer` ticks `input`. If a lease is active and no screen is open, `VirtualInput.tick()` sets `keyPresses` to the seven movement booleans and sets the normalized movement vector exactly as `KeyboardInput` does for those keys. Otherwise it calls `KeyboardInput.tick()`, which reads the real keyboard.
7. The vanilla movement/interaction code and network code do the rest. No movement packet is fabricated and no position is assigned by PlayerBody.

Held-key state is replaced wholesale by each accepted input. Opposite directions cancel. Jump is a held flag; holding it lets vanilla jump again on landing, so controllers generally pulse it. Sprint uses the vanilla sprint input flag. `attack` and `use` are also held flags: a rising edge is a click, holding continues mining/using under vanilla's own timing. For a single placement, send a short lease or a release after the click. In Minecraft 26.4.1's client path, entity attacks are started from `KeyMapping.consumeClick()` (a rising edge), while block mining continues from the held state; a melee controller therefore pulses `attack` at the weapon cooldown. `CombatFollower` does this.

### Screen gating

While `screen_open` is true (container, inventory, chat, pause, etc.), agent movement, look, hotbar selection, attack and use are suspended. The lease can still be accepted and its keys reported; the client simply does not apply them. `close_screen: true` is the one action that works while a screen is open. A player cannot walk around an open chest UI, so this is part of player legality and also prevents an agent from getting stuck after opening a container. The body does not yet click widgets inside a screen; it can only close it.

### Parkour reflex and route execution

`ParkourFollower` composes a `WaypointFollower` with a local support scan. In the direction of the current target it probes `senses.blocks` at 0.05-block steps up to 1.2 blocks ahead for the first missing support, then searches up to 4.5 blocks ahead for the first landing block. A gap up to `maxGapJump` (3.0, with two probe steps of measurement tolerance) is jumped when the edge is within the trigger distance (0.7 in the benchmark) and the player is on the ground and moving fast enough (3.5 blocks/s). If no landing is visible or the gap is too wide/slow, it stops approaching by commanding backward motion. It uses no hidden terrain.

Several details are required for player-like landings and momentum:

- Do not brake in midair. The base follower's brake test is restricted to `on_ground`; pressing backward while airborne just kills forward momentum and makes jumps land short.
- While airborne inside the horizontal target radius, keep forward/sprint toward the target instead of going neutral; the target is not "arrived" until the player is on the ground at `targetY` (201 in the parkour benchmark).
- Intermediate parkour waypoints use a very high `brakeDeceleration` (pass-through) so the agent carries sprint speed across platforms; the final waypoint uses normal braking. Arrival requires the correct height as well as horizontal proximity.
- The benchmark runner detects a fall (feet more than 1.0 below the start level), marks `reason: fell`, teleports to the safe pad, and fails the scenario instead of letting the player die. It also refreshes the crosshair target each client tick and closes any stale client screen before a timed scenario.
- The seeded course generator only emits courses whose centre-to-centre jump lines have a visible support gap within the controller limit; platform lengths 5–7 provide run-up after each landing. It is a deterministic generator, not a hand-authored test set.

### Melee combat

`CombatFollower` is a pure SDK policy over the same observation. It selects one eligible hostile entity from `senses.entities` (nearest, with optional `targetPriority` and `targetTypes`; the current target is kept while visible), aims from the player's eye at the entity's client-visible hitbox centre (`y + height * 0.55`), and turns yaw/pitch at a bounded 1080°/s. It approaches while aligned (sprinting beyond 4.5 blocks), stops pressing forward inside 2.4 blocks, steps back inside 1.25 blocks, and uses an attack range of 3.0 blocks. Optional left/right strafing is available but is not used by the v0.4 benchmark.

Entity attacks are **click-gated**: the controller sends a one-tick `attack: true` only when the current `looking_at` is the target entity, the target is within reach, yaw/pitch are aligned, and `attack_strength` is at least 0.95. The next command releases `attack` so the next click can be a fresh rising edge. It never attacks blocks by accident because the crosshair must be on the target entity. This is why the first live version that held `attack` continuously did not kill the zombie; the attack cooldown gate and one-tick click pulse are required.

The observation adds additive entity fields: `width`, `height`, `eye_height`, `hostile` (`instanceof Enemy`), `velocity` (previous tick displacement ×20, teleport-sized moves zero), creeper-only `swelling`/`ignited`, and living-entity `blocking`/`using_item`. No mob health, equipment, target selection or server-side state is exposed. The combat benchmark uses normal-difficulty zombies, husks, spiders and skeletons, two-mob pairs, a three-mob horde, a creeper, a witch, a shield skeleton, a carved-pumpkin enderman and a critical-hit zombie trial in a closed flat arena; the player is equipped through RCON with an iron sword and full iron armor before the timer (the shield/enderman trials swap the off-hand or helmet). The controller never receives RCON information. RCON is used for setup, victory confirmation (`execute if entity @e[tag=pbcombat]`) and the death-score check.

v0.5 combat options: `creeperEvasion` reads the visible creeper swelling and turns/sprints away at 0.25 until swelling resets and the creeper is 6.5 blocks away; `shield:true` raises an off-hand shield while closing distance; `criticalHits:true` jumps in melee range and attacks only while falling. A carved pumpkin prevents eye-contact anger in the enderman scenario. The combat runner supports `--latency-ms` to delay state-to-input commands; the v0.5 latency check used 100 ms.

v0.6 PvP adds `targetPlayers:true`, which admits `minecraft:player` targets despite `hostile:false`, and `shieldBetweenAttacks:true`. A shield cannot be used on the same tick as an attack: the controller lowers it for one full tick before clicking. PvP profiles strafe, and the recommended axe profile uses an iron axe to break shields. The PvP benchmark runs two real clients (agent and opponent, each with BodyLink) and uses `blocking`/`using_item` to observe an opponent shield. `--human-opponent` leaves the second client to a person. This is scripted-opponent validation plus one human mirror duel and a five-round same-loadout series (2027-01-01; agent won the first match 7.69 s with 8.4 health left, then the series 4–1), not a broad human baseline.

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
- `active` is computed at read time, so no background timer is needed. An expired lease reports neutral keys and cannot apply a pending look/slot/close request; attack/use key mappings and block breaking are released.
- A new world/player never inherits keys or one-shot requests from the old one. Leaving a world clears everything.
- `stop()` clears keys and pending look/slot/close requests immediately. It does not disconnect the player.
- An agent should send state→input at about 20 Hz with a lease of roughly 250 ms, leaving room for scheduling jitter.

## Observation path

`GET /v0/state` calls `Minecraft.submit(() -> observationBuilder.build(control))` and waits up to 2 s. The observation is therefore built on the client thread. HTTP worker threads never read `ClientLevel` or `LocalPlayer` directly.

The state contains the local player, the lease state, the screen state, interaction feedback, and the senses object described in [protocol.md](protocol.md). Player fields include the nine-slot hotbar, off-hand stack, attack cooldown scale, active item use (`using_item`) and block-breaking progress (`breaking`). Blocks come from a bounded box around the player's block position. Each non-air block is kept only if it is inside the optional `sense_fov` cone (default 360° = off) and the ray from the player's eye to its centre is unobstructed (a `ClipContext.Block.OUTLINE` raycast). Entities are alive, non-invisible, non-self entities inside `entity_radius`, similarly FOV- and raycast-filtered from eye to eye, sorted by distance and capped. `looking_at` is the game's current `hitResult`, refreshed on the client tick.

These filters mean the body does not get an ore map or entities through walls. They do **not** yet model human FOV, attention, occlusion memory, or the difference between seeing a block and knowing its state. A player could turn to see a block behind them; the current observation may include it without turning if the ray is clear. Treat v0 as a bounded, line-of-sight sensory layer, not a cognitive model.

`velocity` is deliberately not `getDeltaMovement()`: in 26.4 that field no longer equals the local player's actual movement. PlayerBody exposes the previous completed tick's displacement from `getKnownSpeed()` ×20, in blocks/second. Teleport-sized displacement is reported as zero so a server teleport cannot look like 300 m/s of locomotion or confuse braking.

## Threading

| Thread | Work |
| --- | --- |
| Render/client thread | player tick, VirtualInput, InteractionController, look/slot/close application, hit-result refresh, observation building, world attach/detach |
| Virtual HTTP threads (`newVirtualThreadPerTaskExecutor`) | accept, auth, JSON parsing, state coordination, response |

`ControlState` is synchronized. `accept` and `stop` can be called from HTTP threads; `keysForTick`, `takePendingLook`, `takePendingSlot`, `takePendingCloseScreen` and `snapshot` from the client thread. No Minecraft object is touched from HTTP threads. The only blocking interaction is the client-thread state call with a 2 s timeout.

## Safety and threat model

- The HTTP server always binds `127.0.0.1`. It is not configurable to bind elsewhere.
- All non-health endpoints require a per-install random bearer token stored in `config/playerbody.token` (owner read/write on POSIX). The token is compared in constant time and is not logged. Treat the token as a local secret: any process running as the same user may be able to read it.
- No `Access-Control-Allow-Origin` is sent and JSON POSTs require a non-simple content type, which limits accidental browser cross-origin calls. The token remains the real gate.
- Requests larger than 4096 bytes are rejected. Unknown JSON fields are rejected. Leases are bounded.
- A port bind failure is logged and disables the link; it does not crash Minecraft. The game's own controls remain available.
- If the agent process dies, the lease expires. A human does not need to press a special key.
- When a lease expires, agent-owned attack/use mapping state is released too; block breaking stops, and held item use is released through the vanilla path. The same release happens on world leave, screen open, or `stop()`.
- Interaction can change the world (place/break blocks, use items, open screens). There is no separate undo or policy sandbox; use a disposable world until higher-level safety exists.
- The body cannot undo a server-side effect once sent (for example walking into lava); it is a body, not a policy sandbox. Use a disposable world until higher-level safety exists.
- The mod is not a security boundary against a malicious local user, a malicious server, or a compromised Minecraft client.

## What “player-level” will mean

Player-level is not “the movement looks human.” For this project it means:

- **Success parity:** complete the same mobility tasks as a competent human, without privileged state or actions.
- **Speed parity:** e.g. flat sprint within a small margin of vanilla sprint, and no obviously superhuman acceleration or displacement.
- **Robustness:** recover from collisions, turns, gaps, drops, water and server latency without resetting the world.
- **Generalization:** succeed on held-out terrain, not a memorized benchmark arena.

The movement benchmark v0.2 measures the v0.1 slice (flat sprint, six-gate slalom, one-block step-up, 180° turnaround) plus 1/2/3-block gaps, a mixed floating-platform course, and seeded held-out platform courses. The parkour suite uses a 1080°/s turn-rate policy (the generic `WaypointFollower` default remains 540°/s). Combat Benchmark v0.1 measures seven melee scenarios with normal AI and iron gear. These are regression gates and a foundation for harder tiers, not a full player-level evaluation. v0.2 also added scripted live interaction checks (hotbar, placement, breaking progress, item use, screen gating/close); see [validation.md](validation.md).

## Known limitations and next design questions

- **Parkour scope.** The v0.3 controller handles same-level gaps up to 3 blocks on platform courses with 3- or 5-wide landings and 5–7-long run-ups. It does not yet control sprint speed for 1×1 pillar precision, varying heights, water, ladders, moving platforms, or arbitrary open-world navigation. A fall fails the scenario.
- **Combat scope.** The v0.5 melee controller handles one target at a time (with priority switching) against normal-AI zombies, husks, spiders, skeletons, a creeper (fuse-swelling hit-and-run), a witch, a shield skeleton, a carved-pumpkin enderman and a critical-hit zombie, including two-mob pairs and a three-mob horde in a closed flat arena with iron gear. A plain enderman without a carved pumpkin teleports out of the floating arena and is not handled. Potions/healing consumables, bow/ranged weapons, open-terrain kiting, packet-loss testing and boss fights are not implemented. PvP is covered by the separate v0.6 scope below; a human baseline is still missing. The benchmark's RCON win/death check is measurement only; it is not used by the controller.
- **PvP scope.** Two clients can duel in a 25×25 interior iron arena with player targeting, strafing, shields between attacks and an axe shield-breaker. The recommended axe profile beat scripted baseline and shield-strafing sword opponents 5/5 each, but a same-weapon axe mirror was 2/3 and a sword mirror 1/3. One fair human mirror duel was played on 2027-01-01 (agent won 7.69 s, 8.4 health left), followed by a five-round same-loadout series (agent 4–1); potions, bows, sprint-reset combos, weapon switching and team fights are not modeled. v0.6.1 adds optional golden-apple healing with hotbar slot selection and a retreat during the eat.
- **No general navigation.** Straight-line waypoints, no obstacle map, no path search, no memory, no doors, no water/ladders/portals.
- **Discrete keys.** No analog movement or mouse deltas. Players are also discrete, so this is fine for parity, but a continuous controller may need to choose its own input smoothing.
- **FOV and memory.** Senses are line-of-sight filtered and can additionally use the configurable `sense_fov` view cone (default 360° = off); there is still no attention model or remembered-block memory. A future perception layer should add remembered blocks, confidence and uncertainty.
- **No visual stream.** The body exposes structured senses only. A first-person frame (opt-in, not the sole sense) is a possible optional extension.
- **Tick alignment.** Commands are applied at the next client tick; latency and scheduling jitter are visible. Leases cover them; future controllers should account for tick boundaries.
- **Interaction scope.** `attack` and `use` are raw player inputs with a melee `CombatFollower` policy in the SDK. Block breaking and placement use the vanilla path, but inventory screen widgets, crafting, container transfers, chat, sleeping and trading are not implemented. Opening a container opens a screen; the body can only close it with `close_screen`.
- **Item-use details.** `using_item` reports the vanilla remaining/used ticks and held item. Item-specific semantics (food effects, shields, bows, projectiles) are vanilla; the body does not model their outcomes beyond what the normal client exposes.
- **Anti-cheat and servers.** The server sees normal vanilla movement and rotation. Some servers may treat very fast rotation or automated input as suspicious; that is a policy question for the operator.
- **Version portability.** Only Minecraft 26.4.1 is supported in v0. Minecraft is unobfuscated now, which should make ports less painful, but API changes still require work.

## Extension points

1. Add the next low-level actions (for example inventory-screen widgets, crafting, container transfers, offhand swap) to `InputCommandParser`, `InteractionController` and `ObservationBuilder`. Keep them player-legal and observable, and respect screen gating.
2. Add higher-level controllers in the SDK (obstacle-aware waypoint navigation, fall avoidance, water escape, advanced combat). `ParkourFollower` and `CombatFollower` are the first such layers; keep policies outside the body so different controllers can compete on the same benchmarks.
3. Add optional perceptual layers (FOV, memory, first-person frame) without granting hidden world access.
4. Add a protocol adapter later behind BodyLink if headless deployment becomes important; it can be compared against this native client baseline.
5. Expand the benchmark with human baselines, randomized worlds, dynamic obstacles and latency injection; the seeded held-out course suite is now in place.
