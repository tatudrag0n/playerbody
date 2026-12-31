# Validation notes — v0.1.0 (2026-12-31)

This page records what was actually executed for the v0.1 developer preview, on which software, and what the evidence does not cover. Commands and raw reports are kept in the repository.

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
| `npm --prefix sdk test` | 32/32 passed |
| `npm --prefix sdk run typecheck` | passed, no errors |
| `gradlew build` | passed (compile, test, jar) |

The Java tests cover lease expiry at its deadline, renewal, stop, world leave/enter invalidation, one-shot look consumption, expired look suppression, and strict JSON validation (unknown fields, missing values, wrong types, bounds, yaw wrap, pitch clamp). SDK tests use synthetic observations and a local fake HTTP server for auth, token precedence, 409 handling, waitForWorld, yaw/turn limits, alignment, braking, jump gating, sequence monotonicity, 20 Hz polling, CLI JSON output, timeout and stop-on-exit.

## Live BodyLink checks

On the final build, against the local server:

| Check | Observed |
| --- | --- |
| `GET /v0/health` without auth | HTTP 200 `{ok:true,name:"playerbody",version:"0.1.0",protocol:0}` |
| `GET /v0/state` without auth | HTTP 401 `unauthorized` |
| `POST /v0/input` before a world was joined | HTTP 409 `not_in_world` |
| `GET /v0/state` in-world | `connected:true`, `player` and line-of-sight `senses` present |
| State while sprinting | `velocity.z` 5.608 m/s (after the `getKnownSpeed()` fix); rest velocity is 0 |
| Look request (`yaw:90, pitch:15`) | Next state reports `yaw:90, pitch:15` |
| Jump request at rest | Apex 1.252 blocks above start; landed back at y=201, `on_ground:true` |
| Lease 200 ms, no renewal | Active at 80 ms (107 ms remaining); inactive with all keys false by 380 ms; horizontal speed 0 by 730 ms |

An earlier direct-input run (before the velocity accessor fix, so position-based) also measured 8.85 blocks in 2 s of walking and 11.50 blocks in 2 s of sprinting, compared with the vanilla reference speeds 4.317 and 5.612 m/s. Those direct-input numbers are not used in the benchmark report; the controlled benchmark below is the reference.

The final live-check JSON is at [`benchmarks/results/final-live-checks.json`](../benchmarks/results/final-live-checks.json).

## Movement benchmark

Two consecutive full runs of the four scenarios passed 4/4 both times. Raw reports:

- [`benchmarks/results/local-2026-12-31.json`](../benchmarks/results/local-2026-12-31.json) (run 1)
- [`benchmarks/results/local-2026-12-31-run2.json`](../benchmarks/results/local-2026-12-31-run2.json) (run 2)

Run 1:

| Scenario | Time | Avg speed | Max speed | Path | Settled | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| flat_sprint_48 | 9.39 s | 5.13 m/s | 5.612 m/s | 48.19 m | 0.21 m | PASS |
| slalom_6 | 27.84 s | 4.24 m/s | 5.612 m/s | 118.15 m | 0.66 m | PASS |
| step_up_plateau | 4.79 s | 3.86 m/s | 5.612 m/s | 18.47 m | 0.20 m | PASS |
| turn_around_8 | 2.83 s | 3.32 m/s | 5.612 m/s | 9.38 m | 0.44 m | PASS |

Run 2: 9.39 s, 28.44 s, 4.24 s, 2.81 s; 4/4 passed. Across both runs: `lease_gap_samples=0`, `health_lost=0`, `max_step_per_tick=0.281`, and every safety check was true. Step-up used one jump input and one airborne transition and ended at y=202.

These are single-machine developer-preview measurements. They are not a human baseline, not held-out terrain, and not evidence of full player-level movement. See [benchmark.md](benchmark.md) for definitions and limitations.

## What was not validated

- No human baseline or inter-rater comparison.
- No gap/parkour, water, ladder, dynamic obstacle, latency, packet-loss, or multi-seed tests.
- No long-horizon gameplay (mining, crafting, combat, building, inventory).
- No dedicated real-keyboard takeover test after lease expiry; the fallback path is `KeyboardInput.tick()` and was not exercised with physical key presses. Lease expiry and automatic key release were verified.
- No production multiplayer server or anti-cheat environment.
- Only Minecraft 26.4.1 was built and run.
