# Playerbody Combat Benchmark v0.1

This benchmark asks: **can PlayerBody kill hostile mobs with ordinary player inputs and survive?** It is a regression gate for the v0.4 melee controller, not a claim that PlayerBody can fight every Minecraft mob or a human player.

Definitions are in [`benchmarks/combat-scenarios.json`](../benchmarks/combat-scenarios.json); the runner is [`benchmarks/combat.ts`](../benchmarks/combat.ts). Raw results are in [`benchmarks/results/`](../benchmarks/results/).

## Arena and loadout

- Enclosed 17×17 interior room built at `y=201` (floor at `y=200`, stone walls and roof), in a dedicated flat test world. Natural spawning and time/weather advancement are disabled; difficulty is normal and time is midnight so undead do not burn.
- The player starts at `(10.5, 201, -5.5)`. Mobs spawn 11 blocks away at the listed coordinates with `Tags:["pbcombat"]` and `PersistenceRequired:1b`.
- Loadout: iron sword, iron helmet, iron chestplate, iron leggings, iron boots, empty off-hand. No potions, shields, enchantments, golden apples, or other buffs.
- RCON is used only for arena setup, teleporting, giving gear, summoning mobs, checking whether any `pbcombat` mob remains, and reading the death-count scoreboard. The agent receives only BodyLink observations and sends only BodyLink inputs during the trial.
- The player is healed to full before each trial; a fall or death is a failure. `keep_inventory` and `immediate_respawn` are enabled only so a failed trial can recover for the next one.

## Controller

`CombatFollower` (SDK v0.5.0) selects a visible hostile entity from `senses.entities`, aims at its client-visible hitbox centre (`y + height * 0.55`) with a bounded 1080°/s yaw/pitch turn, approaches with sprint beyond 4.5 blocks, stops pressing forward inside 2.4 blocks, and steps back inside 1.25 blocks. The melee range is 3.0 blocks. The benchmark uses no strafing by default; optional left/right strafing is available.

v0.5 adds several combat policies, all opt-in:

- **Creeper evasion:** for a creeper target, the controller reads the client-visible `swelling` value (0..1). Once it reaches 0.25, the controller turns away and sprints to escape, does not attack, and returns only after swelling is at most 0.01 and the creeper is at least 6.5 blocks away. The benchmark's `creeper_1v1` uses this.
- **Shield:** `shield: true` holds `use` while closing distance to raise an off-hand shield, then releases it for melee attacks. `skeleton_shield_1v1` uses an off-hand shield.
- **Critical hits:** `criticalHits: true` jumps while in melee range and attacks only while falling, when the hit is critical. `zombie_critical_1v1` exercises this option.
- **Carved pumpkin:** `enderman_pumpkin_1v1` wears a carved pumpkin to avoid eye-contact anger. A plain enderman (without the pumpkin) teleported out of the floating arena and timed out; the carved-pumpkin variant is the benchmarked enderman case.
- **Latency option:** `combat.ts --latency-ms N` sleeps between reading state and sending input, for control-latency experiments. A 100 ms zombie trial is recorded in [`combat-dev-latency100.json`](../benchmarks/results/combat-dev-latency100.json) (victory in 5.90 s, 5.5 damage).

Attack is click-gated: the controller sends a one-tick `attack: true` only when the current `looking_at` is the target entity, the target is within reach, yaw/pitch are aligned, and `attack_strength` is at least 0.95. The next command releases `attack` so the next click is a fresh rising edge. This avoids hitting blocks and matches Minecraft 26.4.1's entity-attack path, which consumes click edges rather than holding the key. For multi-mob scenarios `targetPriority` can name type order; `zombie_skeleton_2v1` and `zombie_skeleton_spider_3v1` prioritize the skeleton.

The observation adds client-visible entity `width`, `height`, `eye_height`, `hostile` (`instanceof Enemy`) and `velocity`. No mob health, equipment, or hidden entity list is exposed.

## Scenarios

| ID | Mobs | Success condition | Time target |
| --- | --- | --- | ---: |
| `zombie_1v1` | 1 zombie | all `pbcombat` mobs dead; player alive | 20 s |
| `husk_1v1` | 1 husk | same | 20 s |
| `spider_1v1` | 1 spider | same | 20 s |
| `skeleton_1v1` | 1 skeleton | same | 30 s |
| `zombie_spider_2v1` | zombie + spider | same | 30 s |
| `zombie_skeleton_2v1` | zombie + skeleton | same | 35 s |
| `zombie_skeleton_spider_3v1` | zombie + skeleton + spider | same | 40 s |
| `creeper_1v1` | 1 creeper (swelling-based hit-and-run) | same | 30 s |
| `witch_1v1` | 1 witch | same | 30 s |
| `skeleton_shield_1v1` | 1 skeleton, off-hand shield, `shield:true` | same | 30 s |
| `enderman_pumpkin_1v1` | 1 enderman, carved pumpkin helmet | same | 30 s |
| `zombie_critical_1v1` | 1 zombie, `criticalHits:true` | same | 20 s |

## Metrics and acceptance gate

| Metric | Definition |
| --- | --- |
| `time_ms` | Wall time from the summon command to the runner confirming no tagged mobs remain. |
| `health_lost` | Starting health minus minimum observed health. |
| `min_health`, `final_health` | Lowest and final observed health. |
| `deaths` | Server death-count scoreboard for the player during the trial. |
| `attack_clicks` | Input commands with `attack:true` (one-tick clicks). |
| `target_switches` | Changes between two non-null target entity ids. |
| `path_length_m`, `max_speed_mps`, `max_step_per_tick` | Movement sanity metrics (same definitions as the movement benchmark). |
| `lease_gap_samples` | States after the first input where the lease was inactive. |

A trial passes only if it wins (`victory`), survives (`deaths=0`, minimum health > 0 and final health > 0), finishes within the scenario time target, has zero lease gaps, keeps `max_step_per_tick` ≤ 0.6, keeps `max_speed_mps` ≤ 15.0, and all checks are true. The combat speed gate is higher than the movement gate because vanilla mob knockback (an Enderman hit reached 11.13 m/s) is not locomotion; the per-tick displacement check still catches teleport-sized jumps.

## Results — v0.5.0 (2026-12-31)

Environment: Windows, NVIDIA RTX 3060, Minecraft 26.4.1, Fabric Loader 0.20.1, Fabric API 0.170.1+26.4.1, JDK 25.0.5.1, Node 26.15.1, local vanilla 26.4.1 server in offline mode. The client was built from the v0.5.0 sources and `/v0/health` reported `version:"0.5.0"`.

**Final run: 36/36 trials passed** (12 scenarios × 3 repeats). Raw report: [`benchmarks/results/combat-final-v0.5.0.json`](../benchmarks/results/combat-final-v0.5.0.json). The earlier v0.4.0 21/21 report remains at [`combat-final-v0.4.0.json`](../benchmarks/results/combat-final-v0.4.0.json).

| Scenario | Trials | Time range | Damage taken | Attack clicks | Lowest health | Max speed | Max step |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `zombie_1v1` | 3/3 | 3.38–3.43 s | 0.0 | 4 | 20.0 | 5.61 m/s | 0.281 |
| `husk_1v1` | 3/3 | 3.42–3.65 s | 0.0 | 4 | 20.0 | 5.61 m/s | 0.281 |
| `spider_1v1` | 3/3 | 2.75–3.10 s | 0.0 | 3 | 20.0 | 5.61 m/s | 0.281 |
| `skeleton_1v1` | 3/3 | 3.35–3.41 s | 0.0 | 4 | 20.0 | 5.61 m/s | 0.281 |
| `zombie_spider_2v1` | 3/3 | 5.11–5.85 s | 0.88–2.73 | 6–7 | 17.27 | 11.28 m/s | 0.564 |
| `zombie_skeleton_2v1` | 3/3 | 5.98–6.72 s | 1.38–5.02 | 7–8 | 14.98 | 9.25 m/s | 0.400 |
| `zombie_skeleton_spider_3v1` | 3/3 | 7.59–8.65 s | 2.64–5.40 | 10–11 | 14.60 | 8.98 m/s | 0.449 |
| `creeper_1v1` | 3/3 | 10.73–11.26 s | 0.0 | 4 | 20.0 | 5.61 m/s | 0.281 |
| `witch_1v1` | 3/3 | 4.08–4.58 s | 0.0 | 5–6 | 20.0 | 5.61 m/s | 0.281 |
| `skeleton_shield_1v1` | 3/3 | 5.58–6.75 s | 1.76–3.52 | 8 | 16.48 | 8.00 m/s | 0.400 |
| `enderman_pumpkin_1v1` | 3/3 | 5.61–5.81 s | 4.34–8.68 | 7–8 | 11.32 | 8.00 m/s | 0.400 |
| `zombie_critical_1v1` | 3/3 | 4.14–4.33 s | 2.76–4.14 | 3 | 15.86 | 9.61 m/s | 0.481 |

Across all 36 trials: zero deaths, zero lease gaps, all safety checks true, max speed 11.28 m/s (vanilla knockback), max step 0.564 blocks/tick, lowest observed health 11.32. The creeper hit-and-run run took four attacks and 10.73–11.26 s with no damage; the carved-pumpkin enderman fight was the most damaging (4.34–8.68 damage). The development run for the original six scenarios (18/18) is retained as [`combat-dev-repeat3.json`](../benchmarks/results/combat-dev-repeat3.json).

### Perception and latency checks (v0.5.0)

- With `sense_fov=180` and the player looking horizontally in the arena, `senses.blocks` returned 30 blocks and the maximum 3D angle from the look vector was 90°; with the default `sense_fov=360` the same view returned the full block set. The configuration was restored to 360° before the final combat run.
- `combat.ts --latency-ms 100` on `zombie_1v1` passed in 5.90 s with 5.5 damage and 4 attack clicks; raw report [`combat-dev-latency100.json`](../benchmarks/results/combat-dev-latency100.json). This is a single-scenario latency check, not a packet-loss study.

### What this does and does not show

**Does show:** with an ordinary iron loadout on normal difficulty, `CombatFollower` can select a hostile target, close distance, aim, time clicks to the vanilla attack cooldown, survive arrows and melee, and kill zombies, husks, spiders, skeletons, a creeper (with fuse-swelling hit-and-run), a witch, a shield skeleton, a carved-pumpkin enderman and a critical-hit zombie, including two-mob pairs and a three-mob horde in a closed arena.

**Does not show:** general combat competence. Potions/healing consumables, bow/ranged weapons, open-terrain kiting, packet-loss testing, bosses, PvP and human baselines are not validated. A plain enderman without a carved pumpkin teleports out of the floating arena and times out; the benchmarked enderman uses a carved pumpkin. The arena is flat and enclosed, the gear is fixed, and only normal difficulty was tested.

## Reproduce

See [`benchmarks/README.md`](../benchmarks/README.md). A minimal run:

```sh
node benchmarks/combat.ts --scenario zombie_1v1 \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/combat.json

# all twelve scenarios, three repeats each
node benchmarks/combat.ts --repeat 3 --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/combat-final.json
```
