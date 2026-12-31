# Validation notes — v0.2.0 (2026-12-31)

This page records what was actually executed for the v0.2 developer preview, on which software, and what the evidence does not cover. Commands and raw reports are kept in the repository. The v0.1 movement-only evidence is still available in the v0.1 result files and earlier commit `23abeb4`.

## Environment

| Item | Value |
| --- | --- |
| OS | Windows |
| GPU | NVIDIA GeForce RTX 3060 (Vulkan backend) |
| Minecraft | Java Edition 26.4.1 |
| Fabric Loader | 0.20.1 |
| Fabric API | 0.170.1+26.4.1 |
| Fabric Loom | 1.20.2 |
| JDK | Microsoft OpenJDK 25.0.5.1+2 |
| Node.js | 26.15.1 |
| Server | Vanilla 26.4.1 jar, local `127.0.0.1:25565`, offline mode, flat test world, RCON on loopback |
| Client | Fabric development client via Loom, quick-play to the local server (`-Pplayerbody.quickPlay=127.0.0.1:25565`) |

The test server and its RCON password are local test artifacts and are not committed. A server-side world/arena setup is not part of the distributed mod.

## Automated checks

| Check | Result |
| --- | --- |
| `gradlew test` — `ControlStateTest` | 9/9 passed |
| `gradlew test` — `InputCommandParserTest` | 6/6 passed |
| `gradlew test` — `InteractionControlTest` | 8/8 passed |
| `gradlew test` — `InteractionParserTest` | 6/6 passed |
| `npm --prefix sdk test` | 36/36 passed |
| `npm --prefix sdk run typecheck` | passed, no errors |
| `tsc -p benchmarks/tsconfig.json` | passed, no errors |
| `gradlew build` | passed (compile, test, validateAccessWidener, jar) |

The Java tests cover lease expiry at its deadline, renewal, stop, world leave/enter invalidation, one-shot look/slot/close consumption, expired request suppression, attack/use key state, strict JSON validation, slot bounds and the new interaction field types. SDK tests use synthetic observations and a local fake HTTP server for auth, token precedence, 409 handling, waitForWorld, yaw/turn limits, alignment, braking, jump gating, sequence monotonicity, 20 Hz polling, CLI JSON output, timeout/stop-on-exit, interaction request round-trips and the new observation types.

## Live BodyLink checks (v0.1.0 movement foundation)

These checks were recorded on the v0.1.0 build. The v0.2.0 movement benchmark below re-ran the movement paths after interaction was added. On v0.2.0, `/v0/health` returned `version:"0.2.0"`, and in-world state included the new screen/hotbar/using/breaking fields.

| Check | Observed |
| --- | --- |
| `GET /v0/health` without auth | HTTP 200 `{ok:true,name:"playerbody",version:"0.1.0",protocol:0}` (v0.2.0 returned the same shape with `0.2.0`) |
| `GET /v0/state` without auth | HTTP 401 `unauthorized` |
| `POST /v0/input` before a world was joined | HTTP 409 `not_in_world` |
| `GET /v0/state` in-world | `connected:true`, `player` and line-of-sight `senses` present; `screen_open` and interaction feedback present |
| State while sprinting | `velocity.z` 5.608 m/s; rest velocity is 0 |
| Look request (`yaw:90, pitch:15`) | Next state reports `yaw:90, pitch:15` |
| Jump request at rest | Apex 1.252 blocks above start; landed back at y=201, `on_ground:true` |
| Lease 200 ms, no renewal | Active at 80 ms (107 ms remaining); inactive with all keys false by 380 ms; horizontal speed 0 by 730 ms |

The v0.1 live-check JSON remains at [`benchmarks/results/final-live-checks.json`](../benchmarks/results/final-live-checks.json).

## Live interaction checks (new in v0.2.0)

Scripted HTTP calls through BodyLink on the v0.2.0 build, with RCON used only for world/inventory setup and teleport. Raw summary: [`benchmarks/results/interaction-live-checks-2026-12-31.json`](../benchmarks/results/interaction-live-checks-2026-12-31.json).

| Interaction | Observed |
| --- | --- |
| Hotbar selection | `select_slot:1` changed `selected_slot` 0→1 and `main_hand` to `minecraft:dirt`; selecting 0 restored stone. |
| Block placement | With stone in slot 0 and `looking_at` the top face of `(10,200,-1)`, holding `use` placed `minecraft:stone` at `(10,201,-1)`; main-hand count went 16→15. |
| Block breaking | With a diamond pickaxe in slot 3 and looking at `(10,201,-1)`, holding `attack` produced `breaking.active:true` and `progress` samples 0.178 → 0.711; the block disappeared and `breaking.active` returned false. |
| Held item use | With a golden apple in slot 2, holding `use` produced `using_item.active:true`; `remaining_ticks` counted 31→25→19→14→8→3 while `ticks_used` rose 1→7→13→18→24→29; the stack went 4→3 and `using_item.active` returned false. |
| Screen open | Using a chest at `(10,201,-2)` opened a screen: `screen_open:true`, `screen_type:"ContainerScreen"`. |
| Screen gating | While the screen was open, a lease with `forward:true`, `look yaw:90`, `select_slot:0`, `attack:true`, `use:true` was accepted (`input.active:true`) but position `(10.5,201,-3.5)`, yaw 0 and selected slot 2 were unchanged. |
| Close screen | `close_screen:true` changed `screen_open` to false; a following `select_slot:0` changed the selected slot to 0, so actions resumed. |
| Lease expiry releases attack | A 250 ms attack lease had `breaking.active:true` at 100 ms (118 ms remaining) and `breaking.active:false` plus `input.active:false` at 600 ms. |

The placement/breaking tests used `(10,201,-1)`. The client also calls `Minecraft.pick(1.0F)` each tick to refresh the crosshair hit result instead of relying on the render thread's last frame.

## Movement benchmark

Two consecutive v0.2.0 full runs passed 4/4 both times. Raw reports:

- [`benchmarks/results/local-v0.2-2026-12-31.json`](../benchmarks/results/local-v0.2-2026-12-31.json) (run 1)
- [`benchmarks/results/local-v0.2-2026-12-31-run2.json`](../benchmarks/results/local-v0.2-2026-12-31-run2.json) (run 2)

Run 1:

| Scenario | Time | Avg speed | Max speed | Path | Settled | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| flat_sprint_48 | 9.39 s | 5.15 m/s | 5.612 m/s | 48.35 m | 0.00 m | PASS |
| slalom_6 | 28.23 s | 4.21 m/s | 5.612 m/s | 118.88 m | 0.63 m | PASS |
| step_up_plateau | 4.35 s | 3.98 m/s | 5.612 m/s | 17.28 m | 0.31 m | PASS |
| turn_around_8 | 3.04 s | 3.25 m/s | 5.612 m/s | 9.87 m | 0.37 m | PASS |

Run 2: 9.46 s, 29.24 s, 4.14 s, 3.04 s; 4/4 passed. Across both runs: `lease_gap_samples=0`, `health_lost=0`, `max_step_per_tick=0.281`, and every safety check was true. Step-up used one jump input and ended at y=202.

These are single-machine developer-preview measurements. They are not a human baseline, not held-out terrain, and not evidence of full player-level movement. See [benchmark.md](benchmark.md) for definitions and limitations.

## What was not validated

- No human baseline or inter-rater comparison.
- No gap/parkour, water, ladder, dynamic obstacle, latency, packet-loss, or multi-seed movement tests.
- No inventory-screen widgets, crafting, container transfers, chat, sleeping, trading or portals. Opening a container screen and closing it was validated; editing inside the screen was not.
- No entity combat validation beyond the raw attack path (block breaking and attack-lease release were validated).
- No dedicated physical-keyboard/mouse takeover test after lease expiry; the fallback paths are the vanilla `KeyboardInput.tick()` and vanilla mouse KeyMapping handling. Lease expiry and automatic key release were verified.
- No production multiplayer server or anti-cheat environment.
- Only Minecraft 26.4.1 was built and run.
- The interaction checks were scripted HTTP calls, not a committed automated interaction benchmark; the raw summary is recorded above.
