# Playerbody Movement Benchmark v0.1

This benchmark asks a narrow question: **can the body and a simple controller move through basic spaces using only player-legal actions, and how close is the result to vanilla movement limits?** It is a regression gate and a seed for a harder, human-baselined benchmark, not a claim that PlayerBody already moves like a player.

Definitions and scenario parameters are machine-readable in [`benchmarks/scenarios.json`](../benchmarks/scenarios.json). Raw results are in [`benchmarks/results/`](../benchmarks/results/).

## What is measured

All scenarios use the same arena: a floating 41×61 stone platform whose top surface is `y=201` (`x=-10..30`, `z=-10..50`). The volume `y=201..204` is cleared before each scenario, the floor is rebuilt, and the player is teleported to the scenario's start. RCON is used only for this setup; the trial itself is driven through BodyLink. Difficulty is peaceful, time is day, weather is clear.

The controller under test is the SDK's `WaypointFollower`: Minecraft yaw convention, a 540°/s turn-rate limit, 15° alignment tolerance, 250 ms lease, sprint enabled, default 6 m/s² braking estimate, jump when `on_ground && horizontal_collision`. The runner polls state and sends input at 50 ms intervals. Controller parameters are part of the benchmark and should be reported with results.

### Scenarios

| ID | Task | Success condition |
| --- | --- | --- |
| `flat_sprint_48` | From rest, reach a waypoint 48 blocks south on an empty platform. | Horizontal distance ≤ 0.5 blocks from target. |
| `slalom_6` | Visit six alternating gates across the platform in order. | Each waypoint reached within 0.75 blocks, in order. |
| `step_up_plateau` | A one-block-high plateau spans `x=2..18, z=5..15` at `y=201`. Start on the floor south of it and finish on top. | Reach `(10.5, 13.5)` within 0.6 blocks; finish on the plateau. |
| `turn_around_8` | Start facing 180° away from a waypoint 9 blocks behind; turn and reach it. | Horizontal distance ≤ 0.5 blocks from target. |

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
| `max_step_per_tick` | Largest horizontal displacement between consecutive state samples divided by the player-tick delta. Vanilla sprinting is about 0.281 blocks/tick. |
| `collision_samples`, `jump_inputs`, `airborne_events` | Counts of sampled horizontal collisions, commands with `jump:true`, and transitions from grounded to airborne. |
| `lease_gap_samples` | Sampled states after the first input where `input.active` was false. A well-behaved agent keeps this at zero. |
| `health_lost` | Starting health minus minimum observed health. |
| `settled_distance_to_target_m` | Horizontal distance to the final waypoint 400 ms after `POST /v0/stop`. |

### Acceptance gate

A scenario passes only if all of the following hold:

- it reaches every waypoint (`success`);
- it is within the scenario's provisional time target (`within_time_target`);
- `health_lost` is 0;
- `lease_gap_samples` is 0;
- `max_step_per_tick` ≤ 0.6 (no teleport/noclip-sized step);
- `max_speed_mps` ≤ 7.5 (above the vanilla sprint limit, but not a speed-hack sanity check);
- no other check in the scenario fails.

The time targets (12 s for flat sprint, 35 s for slalom, 12 s for step-up, 8 s for turnaround) are **provisional engineering gates**, not human baselines. They should be tightened or replaced after human and multi-seed data exist.

## Result — 2026-12-31 (mod v0.2.0)

Environment: Windows, NVIDIA RTX 3060, Minecraft 26.4.1, Fabric Loader 0.20.1, Fabric API 0.170.1+26.4.1, JDK 25.0.5.1, Node 26.15.1, local vanilla 26.4.1 server in offline mode. The client was a Loom development client launched with quick play. Two consecutive full v0.2.0 runs passed 4/4 scenarios. The table below is run 1; run 2 is in [`local-v0.2-2026-12-31-run2.json`](../benchmarks/results/local-v0.2-2026-12-31-run2.json). The v0.1.0 results are retained as `local-2026-12-31*.json`.

| Scenario | Result | Time | Avg speed | Max speed | Path | Path efficiency | Settled |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `flat_sprint_48` | PASS | 9.39 s | 5.15 m/s (0.917×) | 5.612 m/s | 48.35 m | 0.993 | 0.00 m |
| `slalom_6` | PASS | 28.23 s | 4.21 m/s | 5.612 m/s | 118.88 m | 0.959 | 0.63 m |
| `step_up_plateau` | PASS | 4.35 s | 3.98 m/s | 5.612 m/s | 17.28 m | 0.984 | 0.31 m |
| `turn_around_8` | PASS | 3.04 s | 3.25 m/s | 5.612 m/s | 9.87 m | 0.912 | 0.37 m |

All runs: `lease_gap_samples=0`, `health_lost=0`, `max_step_per_tick=0.281`, all safety checks true. Step-up used one jump input and one airborne transition and ended at `y=202`; the other scenarios stayed on the floor. Run 2 timings were 9.46 s, 29.24 s, 4.14 s, and 3.04 s, also 4/4.

Raw report: [`benchmarks/results/local-v0.2-2026-12-31.json`](../benchmarks/results/local-v0.2-2026-12-31.json). Interaction checks for the same build are in [validation.md](validation.md).

### What this does and does not show

**Does show:** the body can be driven from outside the game; keys and look apply through vanilla input; leases expire safely; the controller can reach waypoints, turn, brake, and jump onto a one-block step; measurements are reproducible enough for a regression gate on this machine.

**Does not show:** human-level general movement. There are no human baseline runs, no held-out courses, no gaps or parkour, no water, no dynamic obstacles, no multi-seed terrain, no network latency conditions, and no long-horizon navigation. Flat average speed is about 9% below vanilla sprinting speed because of acceleration and braking. Treat the gate as a starting line.

## Next tiers

1. **Gap jump (L4):** 1-, 2-, and 3-block gaps, step-downs, sprint-jump landings. Needs ground-gap detection and a jump timing policy; measure success, falls, damage, overshoot.
2. **Mixed parkour (L5):** short courses combining step-up, gaps, pillars and turns, with randomized layouts and held-out seeds.
3. **Dynamic movement (L6):** chase/evade with mobs, knockback, path correction, latency injection and packet loss.
4. **Navigation with memory (L7):** longer routes, doors, ladders, water, unloaded chunks, return-to-origin; compare to human route times.
5. **Human baseline and statistics:** multiple runs per scenario, confidence intervals, different hardware/servers, and recorded human runs under the same rules.

## Fairness checklist for new scenarios

- No `/tp`, `/give`, `/effect`, `/gamemode`, server plugins, or world edits during the trial; setup only before the timer starts.
- The agent receives only the documented BodyLink observation. No screenshots from an operator, debug HUD, or server-side entity list are smuggled in.
- If a human baseline is compared, both use the same world, start state, tick rate, input restrictions and success criterion.
- Record Minecraft/Fabric versions, server config, arena definition, controller parameters, sampling interval, run count and all failures — not just the best run.
- Keep a check for implausible speed or per-tick displacement so a regression that bypasses the body is caught.

## Reproduce

See [`benchmarks/README.md`](../benchmarks/README.md). The runner needs a local server with RCON enabled; RCON is used for arena setup and teleporting to the start, never for agent actions. The raw JSON report is written with `--out`.
