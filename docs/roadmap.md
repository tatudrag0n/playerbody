# Roadmap

PlayerBody v0.6.1 is a working movement body with same-level gap/parkour locomotion, a first player-legal interaction layer, a broader melee mob combat controller, and a first two-client PvP layer and benchmark. The destination is player-level play in real Minecraft. This is a direction, not a promise of dates.

## M0 — Native movement body (done for v0.1)

- Fabric 26.4.1 client mod; `VirtualInput` on the vanilla `LocalPlayer` path.
- BodyLink v0: state, input, stop, health; loopback + bearer token.
- Short leases with automatic return to the vanilla keyboard.
- Player-centric observation with line-of-sight-filtered nearby blocks/entities.
- TypeScript SDK, `WaypointFollower`, `walk-to` CLI.
- Movement Benchmark v0.1 with flat sprint, slalom, step-up and turnaround; two clean 4/4 runs on the reference machine.
- Java and SDK unit tests, build, documentation, Apache-2.0 license.

## M0.5 — First interaction body (done for v0.2)

- `attack`/`use` as held inputs, fed into vanilla's own `KeyMapping` click/held path (no forged interaction packets).
- Block breaking with `breaking.progress`; placement; held item use with `using_item`; attack cooldown (`attack_strength`).
- Hotbar contents and one-shot slot selection; `off_hand` observation.
- Screen observation (`screen_open`, `screen_type`), screen-aware gating, and `close_screen`; movement/look/slot/interaction suspended while a screen is open.
- Live validation of selection, placement, breaking, golden-apple use, chest open/gating/close, and lease expiry releasing attack.
- Remaining interaction work is the inventory GUI/crafting/container layer below.

## M1 — Player-level locomotion (gap/parkour core done for v0.3; broader M1 open)

**v0.3 status (2026-12-31):** `ParkourFollower` detects visible missing support, chooses sprint-jumps up to 3 blocks, and lands on floating platforms using only `senses.blocks` and player state. The v0.2 benchmark now covers 1/2/3-block gaps, a fixed mixed course, and deterministic seeded courses. The final v0.3.0 runs passed the fixed suite 8/8, development seeds 1–30 30/30, and a fresh held-out set 301–320 20/20, with zero lease gaps, zero health lost, and every safety check true. An earlier candidate held-out set (201–220) at a 0.8-block jump trigger passed 17/20; the three failures were short 3-block landings. Lowering the trigger to 0.7 produced the clean development and fresh held-out runs. The full M1 still includes broader traversal and a human baseline.

1. **Gap awareness and jumping — done for same-level gaps (v0.3).** Use `senses.blocks` to find missing ground, a landing block and gap width; `ParkourFollower` jumps with sprint, overrides a final-target brake when a jump is due, preserves momentum while airborne, and fails a course on a fall. 1/2/3-block gaps and a mixed platform course are in the benchmark.
2. **General obstacle handling — open.** Avoid cliffs, recover from falls, step down safely, route around walls and water. Start with local reactive rules; add a grid/path planner only when the benchmark justifies it.
3. **More traversal — open.** Water, ladders, vines, slabs/stairs, ice, sprint-jump variants, crouch-bridging (when item use exists), variable heights.
4. **Controller profiles — partially done.** `WaypointFollower` and `ParkourFollower` expose turn rate, alignment, braking, jump trigger, look-ahead and gap options; the parkour suite uses 1080°/s turning and pass-through intermediate braking. Comparing multiple controllers on the same benchmark is still open.
5. **Mixed course and held-out layouts — done (v0.3).** The seeded generator emits deterministic 4–5-platform courses with 1–3-block gaps; seeds 1–30 were development, and a fresh held-out set 301–320 was run once after freezing the controller. Report all seeds, including failures.
6. **Human baseline — open.** Record a small number of humans on the same course and rules; publish the protocol and confidence intervals.

v0.3 clears the gap/parkour part of the proposed exit criteria: 100% of the fixed v0.2 gate (8/8), ≥90% on a fresh held-out set (20/20), zero lease gaps, zero health loss, and no step/speed sanity violations. The full M1 exit still needs general traversal and a human comparison.

## M2 — Interaction body (in progress; v0.2 covers the raw player-input slice)

Goal: let an agent act on the world through the same key/mouse-level surface as a player.

- Done in v0.2: edge-triggered and held attack/use, continuous mining, block placement via the current hit result, item use/eating, hotbar selection, screen open/close, block-breaking progress, attack cooldown, screen state.
- Next: inventory-screen widget interaction (click, shift-click, drag, hotbar swap), crafting via the player UI, container transfers, drop and offhand swap, shield use, nearby-item observation.
- Benchmarks: target acquisition, breaking time vs vanilla, placing a short bridge, eating under pressure, simple crafting via the player UI.
- Keep each action player-legal and bounded; no server-side `/give` shortcuts. RCON in tests is setup only.

## M2.5 — Melee mob combat (v0.4 core; breadth added in v0.5)

**v0.4 status (2026-12-31):** Added client-visible entity hitbox dimensions, Enemy status and observed velocity to `senses.entities`. Added `CombatFollower`, which selects a hostile target, aims at the hitbox, closes to melee range, keeps spacing, and pulses one-tick attack clicks only at full vanilla cooldown. Added Combat Benchmark v0.1 with seven scenarios: zombie, husk, spider and skeleton 1v1, zombie+spider and zombie+skeleton 2v1, and a zombie+skeleton+spider 3v1, using normal AI, normal difficulty, iron sword and full iron armor in a closed arena.

The v0.4.0 run passed 21/21 trials (7 scenarios × 3 repeats). The first prototype held attack instead of clicking at cooldown and lost its zombie duel; the fix is documented in [validation.md](validation.md).

**v0.5.0 breadth:** added creeper swelling-based hit-and-run, carved-pumpkin enderman handling (plain enderman teleports out of the floating arena), off-hand shield use, witch fights, critical-hit jumping, a 100 ms latency option, configurable FOV cone filtering, and a one-block step-down movement scenario. The final v0.5.0 combat suite covers 12 scenarios × 3 repeats; see [combat.md](combat.md) and [validation.md](validation.md) for the final report.

- Done: target selection and priority, bounded yaw/pitch aim, approach/sprint/retreat, click-gated attacks at full cooldown, closed-arena combat benchmark, victory/death measurement, entity hitbox senses.
- Done in v0.5: creeper blast evasion, carved-pumpkin enderman fights, shields, critical-hit jumping, witch fights, a 100 ms latency option. Next: potions/healing consumables, bow/ranged weapons, open-terrain kiting, packet loss and boss fights.
- Not validated: human combat baseline, multiple difficulties, enchanted gear, dynamic terrain, or combat against players.

## M3 — Perception, memory and latency

- FOV and attention model for senses; avoid reporting every block behind the player.
- Short-term block/entity memory with timestamps and confidence, so a controller can use information it saw earlier.
- Optional first-person image stream for vision models; structured senses remain available.
- Latency injection and tick-boundary tests; measure control under 50–200 ms delay.
- Observation compression and rate limits for 20 Hz use.

## M3.5 — Player-vs-player (v0.6.0; healing in v0.6.1)

- Done: `targetPlayers`, living-entity `blocking`/`using_item`, `shieldBetweenAttacks` with a one-tick shield release before attacking, strafing collision flips.
- Done: `benchmarks/pvp.ts` with two real clients, RCON arena/loadout setup, scripted sparring and `--human-opponent`.
- Results: final `duel_axe` 5/5 and `duel_basic` 5/5 vs scripted opponents; axe mirror 2/3, sword shield mirror 1/3. The recommended profile is not unbeatable. On 2027-01-01 the user played a fair both-axe mirror; the agent won in 7.69 s with 8.4 health left, then won a five-round same-loadout series 4–1.
- Done in v0.6.1: optional golden-apple healing (1/3 final, 2/3 dev; 3/6 combined, not a measured advantage). Next: broader human baseline, potions, bows, sprint-reset combos, weapon switching and team fights. See [pvp.md](pvp.md).

## M4 — Long-horizon play

- Survival loop: gather, craft, shelter, night, food, tools, nether, End.
- Skill library and planner interfaces above the body; benchmark long-horizon tasks separately from movement.
- Safety policies for lava, falls, hostile mobs, and server rules.

## M5 — Community and ecosystem

- Versioned releases and compatibility notes; contribution guide; issue templates.
- Reproducible benchmark harness, leaderboard, controller zoo (scripted, learned, LLM-driven).
- Additional adapters (for example a headless protocol body) compared behind the same contract.
- External security review of the local API and threat model.

## Near-term issues to open

- [x] Gap-jump controller and L4/L5 scenarios (v0.3; fixed gaps, mixed course, seeded held-out).
- [ ] 1×1-pillar and variable-height parkour, plus shorter-run-up speed control.
- [x] Optional FOV cone filtering for senses (v0.5; `sense_fov`, default 360°).
- [ ] Real keyboard takeover test after lease expiry.
- [ ] Human baseline protocol and first recordings.
- [ ] Inventory-screen/GUI action API and crafting/container benchmarks.
- [ ] Automated interaction benchmark and human baselines for breaking/placement times.
- [x] Melee combat controller and Combat Benchmark v0.1 (v0.4; 21/21 final trials).
- [x] Creeper/enderman handling, shields and critical-hit jumping (v0.5).
- [x] Player targeting, shield-between-attacks timing and two-client PvP benchmark (v0.6; 10/10 vs scripted).
- [x] First human PvP match (2027-01-01; fair both-axe mirror, agent won 7.69 s, 8.4 health left; five-round series agent 4–1).
- [ ] Broad human PvP baseline.
- [x] Optional golden-apple healing for PvP (v0.6.1; 3/6 across final+dev healing axe mirrors).
- [ ] Potions, bow/ranged weapons, open-terrain kiting, packet loss and boss fights.
- [ ] Portability notes for Minecraft versions after 26.4.1.
