# Playerbody Movement Benchmark v0.2

This benchmark asks a narrow question: **can the body and a simple controller move through basic spaces using only player-legal actions, and how close is the result to vanilla movement limits?** It is a regression gate, not a claim that PlayerBody already moves like a person. v0.2 adds gap awareness, sprint-jump landings, a fixed mixed platform course and deterministic seeded held-out courses on top of the v0.1 flat/turn/step suite.

Definitions and fixed scenario parameters are machine-readable in [`benchmarks/scenarios.json`](../benchmarks/scenarios.json); the seeded course generator is [`benchmarks/parkour-courses.ts`](../benchmarks/parkour-courses.ts). Raw results are in [`benchmarks/results/`](../benchmarks/results/). The separate melee-mob suite is documented in [combat.md](combat.md); the two-client player-vs-player suite is in [pvp.md](pvp.md).

## What is measured

All scenarios use the same arena: a floating 41×61 stone platform whose top surface is `y=201` (`x=-10..30`, `z=-10..50`). The volume `y=201..204` is cleared before each scenario, the floor is rebuilt, and the player is teleported to the scenario's start. RCON is used only for this setup; the trial itself is driven through BodyLink. Difficulty is peaceful, time is day, weather is clear. A safe pad at `y=250` holds the player while the next course is cleared and built; it is never used during the measured trial.

The runner polls state and sends at most one input command every 50 ms. Original scenarios use the SDK's `WaypointFollower`: Minecraft yaw convention, 540°/s turn-rate limit, 15° alignment tolerance, 250 ms lease, sprint enabled, 6 m/s² braking estimate, jump when `on_ground && horizontal_collision`. It does not brake while airborne. Controller parameters are part of the benchmark and should be reported with results.

Parkour scenarios use `ParkourFollower`, which wraps `WaypointFollower` and scans only the player-visible `senses.blocks` in the current target direction. The parkour policy uses a 1080°/s turn rate, 15° alignment tolerance, 250 ms lease, 0.7-block jump trigger, 1.2-block look-ahead, 4.5-block landing search, 3.0-block maximum gap (plus two 0.05-block probe steps of grid tolerance), minimum jump speed 3.5 blocks/s, and `targetY:201`. Intermediate waypoints use pass-through braking (`brakeDeceleration:1000`) and the final waypoint uses normal braking. Arrival requires `on_ground` at the target height, not just horizontal proximity.

### Seeded parkour courses

`generateParkourCourse(seed)` deterministically builds a start platform plus 3–4 generated platforms. Gaps are 1–3 blocks, platform widths are 3 or 5, platform lengths are 5–7, and centre shifts are at most 2 blocks (a 3-block gap is straight). Each candidate is validated with a support scan along the centre-to-centre jump line before it is emitted, so every seed is a course whose landing is visible within the controller's gap limit. The generator uses a small seeded PRNG, not hand-tuned geometry. Seeds are selected in advance and the runner reports all seeds, including failures.

### Scenarios

| ID | Task | Success condition |
| --- | --- | --- |
| `flat_sprint_48` | From rest, reach a waypoint 48 blocks south on an empty platform. | Horizontal distance ≤ 0.5 blocks from target. |
| `slalom_6` | Visit six alternating gates across the platform in order. | Each waypoint reached within 0.75 blocks, in order. |
| `step_up_plateau` | A one-block-high plateau spans `x=2..18, z=5..15` at `y=201`. Start on the floor south of it and finish on top. | Reach `(10.5, 13.5)` within 0.6 blocks; finish on the plateau. |
| `turn_around_8` | Start facing 180° away from a waypoint 9 blocks behind; turn and reach it. | Horizontal distance ≤ 0.5 blocks from target. |
| `gap_jump_1` | Cross a 1-block hole in the floor. | Reach `(10.5, 14.5)` grounded at `y=201`. |
| `gap_jump_2` | Cross a 2-block hole in the floor. | Reach `(10.5, 14.5)` grounded at `y=201`. |
| `gap_jump_3` | Cross a 3-block hole in the floor. | Reach `(10.5, 14.5)` grounded at `y=201`. |
| `parkour_mixed_1` | Five floating platforms with alternating diagonal and straight gaps (2.0–2.6 blocks along the path); four waypoints. | Reach all four waypoints grounded at `y=201`, ending on the last platform. |
| `step_down_1` | Start on a one-block-high platform and walk off its edge onto the lower floor. | Reach the far waypoint on the lower floor; `min_y` may drop by at most 1.0. |
| `heldout_<seed>` | Seeded floating-platform course (3–4 gaps; see above). | Reach every waypoint grounded at `y=201`. |

### Metrics

| Metric | Definition |
| --- | --- |
| `time_ms` | Wall time from a settled start observation (two consecutive stable samples) to the first state within the final waypoint radius. Setup/teleport time is excluded. |
| `game_ticks` | Player tick counter difference over the same interval. |
| `path_length_m` | Sum of horizontal displacement between consecutive state samples. Sampling at 50 ms can slightly under-count curved paths. |
| `ideal_path_length_m` | Sum of straight segments from the actual start to the waypoints in order. |
| `avg_speed_mps` | `path_length_m / time_s`. |
| `speed_ratio_vs_sprint` | `avg_speed_mps / 5.612`; the reference is vanilla sprinting speed. |
| `path_efficiency` | `ideal_path_length_m / path_length_m` (near 1 is direct; can slightly exceed 1 when a stop radius lets the path cut a corner). |
| `max_speed_mps` | Largest observed horizontal `player.velocity` magnitude (blocks/s). |
| `max_step_per_tick` | Largest horizontal displacement between consecutive state samples divided by the player-tick delta. Vanilla sprinting is about 0.281 blocks/tick; a sprint-jump is about 0.481. |
| `collision_samples`, `jump_inputs`, `airborne_events` | Counts of sampled horizontal collisions, commands with `jump:true`, and transitions from grounded to airborne. |
| `lease_gap_samples` | Sampled states after the first input where `input.active` was false. A well-behaved agent keeps this at zero. |
| `health_lost` | Starting health minus minimum observed health. |
| `min_y` | Lowest observed feet height. A fall below the start level fails the course. |
| `stayed_on_course` | True when `min_y` stays within 1.0 block of the start height. |
| `settled_distance_to_target_m` | Horizontal distance to the final waypoint 400 ms after `POST /v0/stop`. |

### Acceptance gate

A scenario passes only if all of the following hold:

- it reaches every waypoint (`success`); parkour waypoints additionally require `on_ground` at the configured height;
- it is within the scenario's provisional time target (`within_time_target`);
- `health_lost` is 0;
- `lease_gap_samples` is 0;
- `max_step_per_tick` ≤ 0.6 (no teleport/noclip-sized step);
- `max_speed_mps` ≤ 10.5. This is a sanity gate above vanilla sprint-jump, not a target: observed sprint-jump speed is about 9.61 m/s and the earlier 7.5 gate was too low for jumps;
- `stayed_on_course` is true (no fall);
- no other check in the scenario fails.

The time targets are **provisional engineering gates**, not human baselines: 12 s flat sprint, 35 s slalom, 12 s step-up, 8 s turnaround, 12 s for each fixed gap, 20 s for the mixed course, and 30 s for seeded courses. They should be tightened or replaced after human and multi-seed data exist.

## Results — v0.5.0 (2026-12-31)

Final v0.5.0 fixed run: **9/9 scenarios passed** (the eight v0.3 scenarios plus `step_down_1`). Raw report: [`benchmarks/results/m1-fixed-all-v0.5.0-final.json`](../benchmarks/results/m1-fixed-all-v0.5.0-final.json). The v0.3 held-out results below remain the latest held-out parkour evidence; v0.5 changed only additive entity/FOV observations and added a step-down scenario.

| Scenario | Result | Time | Avg speed | Max speed | Path | Path efficiency | Settled |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `flat_sprint_48` | PASS | 9.22 s | 5.22 m/s (0.930×) | 5.61 m/s | 48.11 m | 0.998 | 0.13 m |
| `slalom_6` | PASS | 28.77 s | 4.19 m/s (0.747×) | 5.61 m/s | 120.56 m | 0.946 | 0.15 m |
| `step_up_plateau` | PASS | 4.91 s | 3.73 m/s (0.665×) | 5.61 m/s | 18.32 m | 0.928 | 0.20 m |
| `turn_around_8` | PASS | 3.54 s | 2.97 m/s (0.530×) | 5.61 m/s | 10.53 m | 0.854 | 0.33 m |
| `gap_jump_1` | PASS | 4.25 s | 4.37 m/s (0.779×) | 9.61 m/s | 18.55 m | 0.970 | 0.39 m |
| `gap_jump_2` | PASS | 4.35 s | 4.37 m/s (0.779×) | 9.61 m/s | 19.01 m | 0.947 | 0.33 m |
| `gap_jump_3` | PASS | 4.01 s | 4.59 m/s (0.818×) | 9.61 m/s | 18.41 m | 0.978 | 0.02 m |
| `parkour_mixed_1` | PASS | 5.41 s | 5.38 m/s (0.958×) | 9.61 m/s | 29.08 m | 1.018 | 0.64 m |
| `step_down_1` | PASS | 2.88 s | 3.45 m/s (0.614×) | 5.61 m/s | 9.91 m | 0.908 | 0.10 m |

Across all nine: zero lease gaps, zero health lost, `stayed_on_course=true`, max step 0.481 blocks/tick, max speed 9.612 m/s. `step_down_1` used the waypoint controller: it walked off the one-block ledge, landed on the lower floor (`min_y` 201 from a start at `y=202`), and reached the waypoint in 2.88 s with no damage.

## Results — v0.3.0 (2026-12-31)

Environment: Windows, NVIDIA RTX 3060, Minecraft 26.4.1, Fabric Loader 0.20.1, Fabric API 0.170.1+26.4.1, JDK 25.0.5.1, Node 26.15.1, local vanilla 26.4.1 server in offline mode. The client was a Loom development client launched with quick play and built from the v0.3.0 sources. All reports below were produced on that build; `/v0/health` reported `version:"0.3.0"`.

### Fixed suite: 8/8

Raw report: [`benchmarks/results/m1-fixed-all-v0.3.0-final.json`](../benchmarks/results/m1-fixed-all-v0.3.0-final.json).

| Scenario | Result | Time | Avg speed | Max speed | Path | Path efficiency | Settled |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `flat_sprint_48` | PASS | 9.80 s | 5.06 m/s (0.901×) | 5.61 m/s | 49.58 m | 0.968 | 0.48 m |
| `slalom_6` | PASS | 30.41 s | 4.23 m/s (0.755×) | 5.61 m/s | 128.77 m | 0.885 | 0.34 m |
| `step_up_plateau` | PASS | 4.70 s | 3.83 m/s (0.682×) | 5.61 m/s | 17.99 m | 0.945 | 0.04 m |
| `turn_around_8` | PASS | 3.50 s | 3.10 m/s (0.552×) | 5.61 m/s | 10.84 m | 0.830 | 0.23 m |
| `gap_jump_1` | PASS | 4.50 s | 4.30 m/s (0.767×) | 9.61 m/s | 19.36 m | 0.930 | 0.05 m |
| `gap_jump_2` | PASS | 4.40 s | 4.49 m/s (0.800×) | 9.61 m/s | 19.76 m | 0.911 | 0.32 m |
| `gap_jump_3` | PASS | 5.10 s | 4.34 m/s (0.774×) | 9.61 m/s | 22.14 m | 0.813 | 0.36 m |
| `parkour_mixed_1` | PASS | 6.60 s | 5.06 m/s (0.902×) | 9.61 m/s | 33.42 m | 0.886 | 0.22 m |

Across the fixed suite: zero lease gaps, zero health lost, `stayed_on_course=true`, max step 0.384 blocks/tick, max speed 9.612 m/s. The gap jumps and mixed course used 1, 1, 1 and 4 airborne transitions respectively. The original four scenarios use 540°/s turning; the parkour scenarios use 1080°/s.

### Development seeded suite: 30/30

Seeds 1–30 were used for development and regression. The final development report, produced with the same controller and 0.7 jump trigger as the fixed suite, is [`benchmarks/results/m1-dev12-trigger07-1-30.json`](../benchmarks/results/m1-dev12-trigger07-1-30.json): **30/30 passed**. Times ranged 4.00–9.30 s, average speed 4.71–5.71 m/s (0.839–1.018× sprint), max speed 9.629 m/s, max step 0.481 blocks/tick, minimum `min_y` 201. All 30 runs had zero lease gaps, zero health loss and every check true.

### Held-out seeded suite: 20/20

Seeds 301–320 were generated and run once after the controller and benchmark were frozen; they were not used for tuning. Raw report: [`benchmarks/results/m1-heldout-301-320-final.json`](../benchmarks/results/m1-heldout-301-320-final.json). **20/20 passed.**

| Seed | Gaps (blocks) | Time | Avg speed | Max step |
| --- | --- | ---: | ---: | ---: |
| `heldout_301` | 1/3/1 | 5.40 s | 5.07 m/s (0.904×) | 0.384 |
| `heldout_302` | 3/1/3/2 | 7.90 s | 4.98 m/s (0.887×) | 0.384 |
| `heldout_303` | 3/2/1/2 | 7.10 s | 5.12 m/s (0.913×) | 0.384 |
| `heldout_304` | 2/2/2 | 5.60 s | 5.08 m/s (0.906×) | 0.384 |
| `heldout_305` | 2/1/3/2 | 5.90 s | 5.45 m/s (0.971×) | 0.384 |
| `heldout_306` | 1/1/3/1 | 6.30 s | 5.22 m/s (0.929×) | 0.384 |
| `heldout_307` | 3/3/3 | 7.51 s | 4.65 m/s (0.829×) | 0.384 |
| `heldout_308` | 3/1/3/2 | 6.70 s | 5.27 m/s (0.939×) | 0.384 |
| `heldout_309` | 3/3/3 | 7.81 s | 4.50 m/s (0.802×) | 0.384 |
| `heldout_310` | 1/3/2/1 | 7.20 s | 5.10 m/s (0.909×) | 0.384 |
| `heldout_311` | 3/1/3/1 | 7.00 s | 5.04 m/s (0.898×) | 0.385 |
| `heldout_312` | 1/2/3 | 5.90 s | 4.89 m/s (0.871×) | 0.384 |
| `heldout_313` | 3/2/1 | 5.20 s | 5.04 m/s (0.898×) | 0.384 |
| `heldout_314` | 2/3/3 | 5.90 s | 4.91 m/s (0.875×) | 0.384 |
| `heldout_315` | 3/3/2/3 | 9.00 s | 4.72 m/s (0.841×) | 0.384 |
| `heldout_316` | 1/2/1 | 4.50 s | 5.29 m/s (0.943×) | 0.385 |
| `heldout_317` | 1/3/1/3 | 6.80 s | 5.25 m/s (0.936×) | 0.384 |
| `heldout_318` | 1/3/1 | 5.60 s | 5.09 m/s (0.906×) | 0.384 |
| `heldout_319` | 3/3/1 | 6.00 s | 4.87 m/s (0.867×) | 0.384 |
| `heldout_320` | 1/2/1/2 | 6.30 s | 5.22 m/s (0.930×) | 0.385 |

Across all 20: zero lease gaps, zero health lost, `stayed_on_course=true`, min `min_y` 201, max speed 9.628 m/s, max step 0.385 blocks/tick, all checks true. Times ranged 4.50–9.00 s and average speed 4.50–5.45 m/s (0.802–0.971× sprint).

An earlier candidate held-out set (201–220) was run with the 0.8-block jump trigger and passed 17/20; the three failures were short landings on 3-block gaps. That set was used to diagnose the early-takeoff timing and is recorded in [`benchmarks/results/m1-candidate-201-220-trigger08.json`](../benchmarks/results/m1-candidate-201-220-trigger08.json). After lowering the trigger to 0.7, the development suite 1–30 passed 30/30 and the fresh final set above passed 20/20.

### What this does and does not show

**Does show:** the body can be driven from outside the game; keys and look apply through vanilla input; leases expire safely; the controller can reach waypoints, turn, brake, step up, detect missing support from the client-visible block list, sprint-jump 1–3-block gaps, land on floating platforms, and succeed on a fresh deterministic seeded set within the safety gates. The parkour measurements are reproducible enough for a regression gate on this machine.

**Does not show:** human-level general movement. There is no human baseline, no 1×1-pillar precision, no variable-height parkour, no water/ladders/slabs/stairs, no dynamic obstacles, no latency/packet-loss testing and no long-horizon navigation. The seeded generator uses 3- or 5-wide landings with 5–7-block run-ups; shorter landings need more precise sprint-speed control. Treat this as a milestone for same-level gap/parkour locomotion, not the end of player-level movement.

## Next tiers

1. **Precise parkour:** 1×1 pillars, step-downs, variable heights, slabs/stairs, speed control for short landings, and jump timing under 20 Hz sampling jitter.
2. **General obstacle handling:** avoid cliffs, route around walls and water, recover from falls, and choose a jump/walk strategy per obstacle.
3. **Dynamic movement:** chase/evade with mobs, knockback, path correction, latency injection and packet loss.
4. **Navigation with memory:** longer routes, doors, ladders, water, unloaded chunks, return-to-origin; compare to human route times.
5. **Human baseline and statistics:** multiple runs per scenario, confidence intervals, different hardware/servers, and recorded human runs under the same rules.

## Fairness checklist for new scenarios

- No `/tp`, `/give`, `/effect`, `/gamemode`, server plugins, or world edits during the trial; setup only before the timer starts. The safe pad and RCON teleports are setup only; a fall during a trial is a failure.
- The agent receives only the documented BodyLink observation. No screenshots from an operator, debug HUD, or server-side entity list is smuggled in. `ParkourFollower` uses only `senses.blocks` and player state.
- Seeded courses are generated before the trial from the seed; report every seed, including failures, not just the best run.
- If a human baseline is compared, both use the same world, start state, tick rate, input restrictions and success criterion.
- Record Minecraft/Fabric versions, server config, arena definition, controller parameters, sampling interval, run count and all failures — not just the best run.
- Keep a check for implausible speed or per-tick displacement so a regression that bypasses the body is caught.

## Reproduce

See [`benchmarks/README.md`](../benchmarks/README.md). The runner needs a local server with RCON enabled; RCON is used for arena setup, the safe pad and teleporting to the start, never for agent actions. The raw JSON report is written with `--out`.

```sh
# Fixed 8-scenario suite
node benchmarks/run.ts --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt --out benchmarks/results/local.json

# Deterministic seeded held-out set
node benchmarks/run.ts --random 20 --seed-start 301 \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt --out benchmarks/results/heldout.json
```
