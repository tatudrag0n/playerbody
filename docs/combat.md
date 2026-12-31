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

`CombatFollower` (SDK v0.4.0) selects a visible hostile entity from `senses.entities`, aims at its client-visible hitbox centre (`y + height * 0.55`) with a bounded 1080°/s yaw/pitch turn, approaches with sprint beyond 4.5 blocks, stops pressing forward inside 2.4 blocks, and steps back inside 1.25 blocks. The melee range is 3.0 blocks. The benchmark uses no strafing by default; optional left/right strafing is available.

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

A trial passes only if it wins (`victory`), survives (`deaths=0` and final health > 0), finishes within the scenario time target, has zero lease gaps, keeps `max_step_per_tick` ≤ 0.6, keeps `max_speed_mps` ≤ 10.5 (knockback and mob movement can exceed sprint speed), and all checks are true.

## Results — v0.4.0 (2026-12-31)

Environment: Windows, NVIDIA RTX 3060, Minecraft 26.4.1, Fabric Loader 0.20.1, Fabric API 0.170.1+26.4.1, JDK 25.0.5.1, Node 26.15.1, local vanilla 26.4.1 server in offline mode. The client was built from the v0.4.0 sources and `/v0/health` reported `version:"0.4.0"`.

**Final run: 21/21 trials passed** (7 scenarios × 3 repeats). Raw report: [`benchmarks/results/combat-final-v0.4.0.json`](../benchmarks/results/combat-final-v0.4.0.json).

| Scenario | Trials | Time range | Damage taken | Attack clicks | Lowest health | Max speed | Max step |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `zombie_1v1` | 3/3 | 3.37–3.43 s | 0.0 | 4 | 20.0 | 5.61 m/s | 0.281 |
| `husk_1v1` | 3/3 | 3.36–3.42 s | 0.0 | 4 | 20.0 | 5.61 m/s | 0.281 |
| `spider_1v1` | 3/3 | 2.81–3.22 s | 0.0–0.93 | 3 | 19.07 | 8.00 m/s | 0.400 |
| `skeleton_1v1` | 3/3 | 3.38–4.55 s | 0.0–2.64 | 4–5 | 17.36 | 8.00 m/s | 0.400 |
| `zombie_spider_2v1` | 3/3 | 5.31–5.61 s | 0.88–2.18 | 6–8 | 17.82 | 9.38 m/s | 0.400 |
| `zombie_skeleton_2v1` | 3/3 | 6.28–6.68 s | 1.38–2.76 | 9–10 | 17.24 | 9.89 m/s | 0.309 |
| `zombie_skeleton_spider_3v1` | 3/3 | 7.92–9.52 s | 4.44–8.16 | 10–11 | 11.84 | 9.39 m/s | 0.469 |

Across all 21 trials: zero deaths, zero lease gaps, all safety checks true, max speed 9.89 m/s, max step 0.469 blocks/tick. The hardest case (three-mob horde) left the player at 11.84 health. The three-repeat development run for the original six scenarios (18/18) is retained as [`combat-dev-repeat3.json`](../benchmarks/results/combat-dev-repeat3.json).

### What this does and does not show

**Does show:** with an ordinary iron loadout on normal difficulty, `CombatFollower` can select a hostile target, close distance, aim, time clicks to the vanilla attack cooldown, survive arrows and melee, and kill zombies, husks, spiders, skeletons, two-mob pairs and a three-mob horde in a closed arena.

**Does not show:** general combat competence. Creeper blast evasion, enderman teleport handling, shields, potions, ranged weapons, critical-hit jumping, open-terrain kiting, latency/packet loss, bosses, PvP and human baselines are not validated. The arena is flat and enclosed, the gear is fixed, and only normal difficulty was tested.

## Reproduce

See [`benchmarks/README.md`](../benchmarks/README.md). A minimal run:

```sh
node benchmarks/combat.ts --scenario zombie_1v1 \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/combat.json

# all seven scenarios, three repeats each
node benchmarks/combat.ts --repeat 3 --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/combat-final.json
```
