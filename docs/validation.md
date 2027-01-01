# Validation notes — v0.7.0 (2026-12-31)

This page records what was actually executed for the v0.7.0 developer preview, on which software, and what the evidence does not cover. v0.6 adds player-target PvP, a two-client PvP benchmark, `blocking`/`using_item` entity observation, and shield-between-attacks timing; v0.6.1 adds optional golden-apple healing. Earlier evidence is retained below. Raw reports are in [`benchmarks/results/`](../benchmarks/results/).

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

The test server and its RCON password are local test artifacts and are not committed. A server-side world/arena setup is not part of the distributed mod. The v0.6.0/v0.6.1 clients reported `version:"0.6.0"`/`version:"0.6.1"` from `/v0/health` after the final rebuild and restart.

## Automated checks

| Check | Result |
| --- | --- |
| `gradlew test` — `ControlStateTest` | 9/9 passed |
| `gradlew test` — `InputCommandParserTest` | 6/6 passed |
| `gradlew test` — `InteractionControlTest` | 8/8 passed |
| `gradlew test` — `InteractionParserTest` | 6/6 passed |
| `npm --prefix sdk test` | 66/66 passed |
| `npm --prefix sdk run typecheck` | passed, no errors |
| `tsc -p benchmarks/tsconfig.json` | passed, no errors |
| `gradlew build` | passed (compile, test, validateAccessWidener, jar) |

SDK tests use synthetic observations and a local fake HTTP server. In v0.3 they additionally cover `ParkourFollower` gap scans (1/2/3-block gaps, missing landing, speed threshold, measurement tolerance), grounded target-height arrival, airborne momentum preservation, jump precedence over final-target braking, and the midair no-braking rule. In v0.4 they add `CombatFollower` target selection/priority, bounded aiming, approach/retreat movement, click-only attacks gated by the crosshair and `attack_strength`, and neutral behaviour without hostiles. In v0.5 they add creeper swelling retreat, shield raise/release, critical-hit jump gating, and related option tests. In v0.6 they add player targeting (`targetPlayers`) and the one-tick shield-lower-before-attack sequence. In v0.6.1 they add golden-apple selection/healing and its slot-return sequence. The Java test counts are unchanged from v0.2 because the Java interaction API was not changed; entity observation fields were added additively.

## Live v0.6.0 PvP validation

Two Minecraft 26.4.1 clients (`Player53` on BodyLink port 8734 and `PvPOpponent` on port 8735) joined the same local server. Both reported `version:"0.6.0"`. The PvP runner built a 27×27 arena, gave both players full iron armor, a shield and the scenario weapon, and ran scripted duels at 20 Hz. Reports: [`pvp-final-axe-v0.6.0.json`](../benchmarks/results/pvp-final-axe-v0.6.0.json), [`pvp-final-basic-v0.6.0.json`](../benchmarks/results/pvp-final-basic-v0.6.0.json).

| Final v0.6.0 PvP suite | Rounds | Agent wins | Agent deaths | Time | Agent health left |
| --- | ---: | ---: | ---: | ---: | ---: |
| `duel_axe` — agent iron axe + shield vs iron sword + shield, both strafe and shield between attacks | 5 | **5** | 0 | 12.47–16.84 s | 4.4–17.9 (avg 10.2) |
| `duel_basic` — agent sword + shield vs baseline opponent | 5 | **5** | 0 | 7.16–8.58 s | 13.8–20.0 (avg 17.5) |

Across the two final suites: **10/10 agent wins**, zero agent deaths, all rounds ended by opponent death. The recommended axe profile is not unbeatable: `duel_axe_mirror` (both use axes) was 2/3, `duel_shield` (both sword + shield) was 1/3, `duel_axe_crit` (critical jumps) was 0/3, and `duel_axe_no_strafe` was 2/3. The lower-profile reports are in [`pvp-dev-axe-mirror-v0.6.0.json`](../benchmarks/results/pvp-dev-axe-mirror-v0.6.0.json), [`pvp-dev-shield-v0.6.0.json`](../benchmarks/results/pvp-dev-shield-v0.6.0.json), [`pvp-dev-axe-crit-v0.6.0.json`](../benchmarks/results/pvp-dev-axe-crit-v0.6.0.json), and [`pvp-dev-axe-nostrafe-v0.6.0.json`](../benchmarks/results/pvp-dev-axe-nostrafe-v0.6.0.json).

Blocking observation was checked live: after the opponent held a shield, the agent's state reported the `minecraft:player` entity with `blocking: true` and `using_item: true`. The first shield-between-attacks attempt lost because the raised shield suppressed the agent's own clicks; lowering it for one tick before clicking fixed the sequence, after which the axe and basic suites passed 5/5 each.

### v0.6.1 golden apple healing

`CombatFollower` now has an opt-in `healBelow` threshold. It auto-finds a golden apple in the observed hotbar, selects it, backs away with `use` held for `healDurationMs`, then returns to the previous slot and resumes combat. The new scenario `duel_axe_heal` gives both players three golden apples and healing below 8 health in addition to the axe/shield mirror profile. Final v0.6.1 result: **1/3 agent wins**, 13.56–46.72 s, report [`pvp-final-axe-heal-v0.6.1.json`](../benchmarks/results/pvp-final-axe-heal-v0.6.1.json); the earlier v0.6.0 development run was 2/3, [`pvp-dev-axe-heal-v0.6.0.json`](../benchmarks/results/pvp-dev-axe-heal-v0.6.0.json). Combined 3/6, the same rough rate as the no-heal axe mirror: healing is a capability, not a measured advantage against an equally equipped opponent. A sprint-pressure experiment was worse (1/3) and was discarded. A v0.6.1 recommended-axe regression smoke still passed 1/1.

`--human-opponent` was smoke-tested with an idle second client (agent won; [`pvp-human-mode-smoke-v0.6.0.json`](../benchmarks/results/pvp-human-mode-smoke-v0.6.0.json)). The `--wait-for-human` gate was smoke-tested by sending a BodyLink look change to the opponent; the runner detected activity, started the countdown and completed the duel ([`pvp-human-ready-gate-smoke.json`](../benchmarks/results/pvp-human-ready-gate-smoke.json)).

### First human duel (2027-01-01)

The user controlled `PvPOpponent`. The first axe-vs-sword test was rejected as unfair and is not counted ([report](../benchmarks/results/pvp-human-live-duel-axe-vs-sword.json)). After making the arena day-lit, raising the timeout to 180 s, checking full health before start and allowing a moving human start, the fair mirror gave both players an iron axe + shield and full iron armor. Both started at 20.0 health; the agent won in **7.69 s** with **8.4 health remaining** and the opponent at 0. The server log records `PvPOpponent was slain by Player30`. Report: [`pvp-human-live-duel-mirror.json`](../benchmarks/results/pvp-human-live-duel-mirror.json). A five-round same-loadout series followed: **agent 4, user 1**, all rounds starting at 20.0/20.0 health. Round 4 was the user win (agent died in 4.70 s with the user at 12.4 health); the other four were agent wins (7.44–17.66 s). Report: [`pvp-human-live-series5.json`](../benchmarks/results/pvp-human-live-series5.json). This is one mirror match plus a five-round series, not a broad human baseline.

Post-v0.6.1 breadth (bow, stages, sword opening timing, dynamic switching, enchanted gear, potions) and its honest human record are summarized in [pvp-breadth.md](pvp-breadth.md). The latest human result there is one win in `duel_enchanted_potions` on `pillars` (36.68 s); other varied human matches remain losses.

## Live v0.5.0 combat, perception and traversal validation

Final v0.5.0 reports:

| Suite | Result | Report |
| --- | ---: | --- |
| Combat (12 scenarios × 3 repeats) | **36/36** | [`combat-final-v0.5.0.json`](../benchmarks/results/combat-final-v0.5.0.json) |
| Fixed movement (8 prior scenarios + step-down) | **9/9** | [`m1-fixed-all-v0.5.0-final.json`](../benchmarks/results/m1-fixed-all-v0.5.0-final.json) |
| 100 ms latency zombie trial | 1/1 | [`combat-dev-latency100.json`](../benchmarks/results/combat-dev-latency100.json) |

Across the 36 combat trials: zero deaths, zero lease gaps, all safety checks true, max speed 11.28 m/s (vanilla knockback), max step 0.564 blocks/tick, lowest observed health 11.32. Creeper hit-and-run won 3/3 in 10.73–11.26 s with no damage; carved-pumpkin enderman won 3/3 with 4.34–8.68 damage; shield skeleton, witch and critical-hit zombie also won 3/3. The combat speed gate is 15.0 m/s (the previous 10.5 gate falsely rejected an Enderman knockback sample of 11.13 m/s); the per-tick displacement gate remains 0.6.

Live FOV check: with `sense_fov=180`, horizontal view in the arena returned 30 blocks and the maximum 3D angle from the look vector was 90°; with the default 360° the same view returned the full block set. The config was restored to 360° before the final runs. The initial FOV90 trial returned zero blocks because the 90° 3D cone excluded the nearby floor blocks and farther floor blocks were occluded; this is expected geometry, not a sensor failure.

The artificial latency check slept 100 ms between state and input for `zombie_1v1`: victory in 5.90 s, 5.5 damage, 4 attack clicks. This is a single scenario, not a packet-loss study. A plain enderman (without a carved pumpkin) teleported out of the floating arena and timed out; `enderman_pumpkin_1v1` is the validated enderman case.

The v0.5 fixed movement run adds `step_down_1`: start at `y=202` on a raised platform, walk off the one-block ledge, reach the lower-floor waypoint at `y=201` in 2.88 s with no damage, zero lease gaps and all checks true. The v0.3 held-out parkour evidence below remains the latest held-out set.

## Live v0.4.0 combat validation

Final run: **21/21 trials passed** (7 scenarios × 3 repeats) on the v0.4.0 build. Raw report: [`combat-final-v0.4.0.json`](../benchmarks/results/combat-final-v0.4.0.json). Definitions and full table: [combat.md](combat.md).

| Scenario | Trials | Time range | Damage taken | Lowest health |
| --- | ---: | ---: | ---: | ---: |
| zombie_1v1 | 3/3 | 3.37–3.43 s | 0.0 | 20.0 |
| husk_1v1 | 3/3 | 3.36–3.42 s | 0.0 | 20.0 |
| spider_1v1 | 3/3 | 2.81–3.22 s | 0.0–0.93 | 19.07 |
| skeleton_1v1 | 3/3 | 3.38–4.55 s | 0.0–2.64 | 17.36 |
| zombie_spider_2v1 | 3/3 | 5.31–5.61 s | 0.88–2.18 | 17.82 |
| zombie_skeleton_2v1 | 3/3 | 6.28–6.68 s | 1.38–2.76 | 17.24 |
| zombie_skeleton_spider_3v1 | 3/3 | 7.92–9.52 s | 4.44–8.16 | 11.84 |

Across all 21 trials: zero deaths, zero lease gaps, all checks true, max speed 9.89 m/s (including knockback), max step 0.469 blocks/tick. The development run for the original six scenarios (18/18) is retained as [`combat-dev-repeat3.json`](../benchmarks/results/combat-dev-repeat3.json).

### Tuning history and the failed first prototype

The first live prototype held `attack: true` while the crosshair was on the zombie and lost the duel. In Minecraft 26.4.1's client path, entity attacks are started from `KeyMapping.consumeClick()` (a rising edge); holding the mapping down only continues block mining. The controller was corrected to emit a one-tick attack click only when `attack_strength >= 0.95`, releasing it on the next command so the next hit is a fresh click. The first corrected zombie duel won in 3.78 s without damage. The three-repeat development run for the original six scenarios passed 18/18, and the final v0.4.0 run passed 21/21. The failed prototype is not an acceptance report; no final-run failures occurred.

The combat arena and loadout are intentionally fixed: normal difficulty, midnight, an enclosed 17×17 room, iron sword and full iron armor, no potions or shields. The runner checks victory with `execute if entity @e[tag=pbcombat]` and deaths with a `deathCount` scoreboard; RCON is never used to drive the controller. The player is healed and re-equipped before each trial.

## Live v0.3.0 parkour validation

### Final runs

All three reports below were produced on the final v0.3.0 build with the final controller policy (parkour turn rate 1080°/s, jump trigger 0.7 blocks, pass-through intermediate waypoints, grounded arrival at `targetY:201`).

| Suite | Seeds | Result | Report |
| --- | --- | --- | --- |
| Fixed v0.2 scenarios | — | **8/8** | [`m1-fixed-all-v0.3.0-final.json`](../benchmarks/results/m1-fixed-all-v0.3.0-final.json) |
| Development parkour | 1–30 | **30/30** | [`m1-dev12-trigger07-1-30.json`](../benchmarks/results/m1-dev12-trigger07-1-30.json) |
| Final held-out parkour | 301–320 | **20/20** | [`m1-heldout-301-320-final.json`](../benchmarks/results/m1-heldout-301-320-final.json) |

The final held-out seeds 301–320 were generated and run once after the controller and benchmark were frozen; they were not used for tuning. Across all 20: time 4.50–9.00 s, average speed 4.50–5.45 m/s (0.802–0.971× sprint), max speed 9.628 m/s, max step 0.385 blocks/tick, minimum `min_y` 201, zero lease gaps, zero health lost, `stayed_on_course=true`, and every check true.

Across the 30 development seeds: time 4.00–9.30 s, average speed 4.71–5.71 m/s (0.839–1.018× sprint), max speed 9.629 m/s, max step 0.481 blocks/tick, minimum `min_y` 201, zero lease gaps, zero health lost, all checks true. Across the fixed 8 scenarios: zero lease gaps, zero health lost, max step 0.384 blocks/tick, max speed 9.612 m/s, all checks true. The fixed-suite times are in [benchmark.md](benchmark.md); the 20 held-out seed rows are also listed there.

### Tuning history and failures

An earlier candidate held-out set (seeds 201–220) was run with the then-current 0.8-block jump trigger. It passed 17/20; seeds 204, 215 and 220 failed with `reason: fell` at 3-block gaps after landing short. The diagnosis was that the 0.8 trigger jumped a fraction of a block too early, leaving the sprint-jump a few centimetres short. That candidate set was used to diagnose the issue and is retained as [`m1-candidate-201-220-trigger08.json`](../benchmarks/results/m1-candidate-201-220-trigger08.json); it is **not** the final held-out set. After lowering `jumpTriggerDistance` to 0.7, seeds 204, 215 and 220 passed 3/3 runs each, the development suite 1–30 passed 30/30, the fixed suite was re-run at 8/8, and the fresh final held-out set 301–320 passed 20/20.

Other development iterations included tuning platform run-up length (platforms are now 5–7 blocks long), allowing two probe steps of gap-measurement tolerance for diagonal gaps, faster 1080°/s parkour turning, and airborne momentum/braking fixes. Earlier exploratory reports are not used as acceptance evidence; the three final reports above are.

## Earlier v0.2.0 interaction evidence (unchanged code path)

These checks were recorded on the v0.2.0 build with scripted BodyLink calls. The interaction source is unchanged in v0.3.0/v0.4.0/v0.5.0; it was not re-run in this validation cycle. Raw summary: [`benchmarks/results/interaction-live-checks-2026-12-31.json`](../benchmarks/results/interaction-live-checks-2026-12-31.json).

| Interaction | Observed |
| --- | --- |
| Hotbar selection | `select_slot:1` changed `selected_slot` 0→1 and `main_hand` to `minecraft:dirt`; selecting 0 restored stone. |
| Block placement | Holding `use` placed `minecraft:stone` at `(10,201,-1)`; main-hand count went 16→15. |
| Block breaking | A diamond pickaxe produced `breaking.progress` 0.178→0.711; the block disappeared and `breaking.active` returned false. |
| Held item use | A golden apple produced `using_item.active:true` with remaining/used ticks counting down; the stack went 4→3. |
| Screen open | A chest opened `screen_open:true`, `screen_type:"ContainerScreen"`. |
| Screen gating | A lease with movement/look/slot/attack/use was accepted but left position, yaw and selected slot unchanged. |
| Close screen | `close_screen:true` closed the screen; the next slot selection applied. |
| Lease expiry releases attack | A 250 ms attack lease had `breaking.active:true` at 100 ms and false plus `input.active:false` at 600 ms. |

The v0.1.0 live checks (health/auth, state, look, jump, lease expiry) and the v0.2.0 four-scenario movement reports remain in the repository history and [`benchmarks/results/`](../benchmarks/results/).

## What was not validated

- No broad human baseline or inter-rater comparison (one human mirror duel is recorded).
- No 1×1-pillar precision, variable-height parkour, water, ladders, slabs/stairs, dynamic obstacles, packet-loss or long-horizon movement tests (v0.3 parkour plus the v0.5 step-down only).
- The seeded generator uses 3- or 5-wide landings with 5–7-block run-ups; shorter landings and jump timing under more severe scheduler jitter remain future work.
- No inventory-screen widgets, crafting, container transfers, chat, sleeping, trading or portals. Opening a container screen and closing it was validated; editing inside the screen was not.
- Combat was validated for the 12 listed scenarios (normal difficulty, iron gear, enclosed flat arena, normal AI), including creeper hit-and-run, carved-pumpkin enderman, shield, witch and critical-hit mode. PvP was validated against scripted opponents and one human mirror duel (v0.6.1); a broad human baseline remains untested. Potions/healing consumables, bow/ranged weapons, open-terrain kiting, packet-loss testing and bosses were not validated.
- No dedicated physical-keyboard/mouse takeover test after lease expiry; the fallback paths are the vanilla `KeyboardInput.tick()` and vanilla mouse KeyMapping handling. Lease expiry and automatic key release were verified.
- No production multiplayer server or anti-cheat environment.
- Only Minecraft 26.4.1 was built and run.
- The interaction checks were scripted HTTP calls, not a committed automated interaction benchmark; the raw summary is recorded above. They were not re-run on v0.3.0, v0.4.0, v0.5.0, v0.6.0 or v0.6.1.
