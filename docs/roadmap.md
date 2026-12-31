# Roadmap

PlayerBody v0.2 is a working movement body, a first player-legal interaction layer, and a movement benchmark. The destination is player-level movement in real Minecraft, then broader player-legal agency. This is a direction, not a promise of dates.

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

## M1 — Player-level locomotion

Goal: complete a mixed parkour course without privileged actions, with success and speed approaching a competent human.

1. **Gap awareness and jumping.** Use `senses.blocks` to detect missing ground ahead, estimate gap width and landing block, and choose walk-jump vs sprint-jump timing. Add 1/2/3-block gap and step-down scenarios.
2. **General obstacle handling.** Avoid walking off cliffs, recover from falls, step up ledges, route around walls and water. Start with local reactive rules; add a grid/path planner only when the benchmark justifies it.
3. **More traversal.** Water, ladders, vines, slabs/stairs, ice, sprint-jump, crouch-bridging (when item use exists).
4. **Controller profiles.** Tune turn rate, brake deceleration, sprint and jump timing; expose options and compare controllers on the same benchmark.
5. **Mixed course and held-out layouts.** Randomize gate positions within a seeded arena; report success rate, falls, damage, time and path efficiency across seeds.
6. **Human baseline.** Record a small number of humans on the same course and rules; publish the protocol and confidence intervals.

Exit criteria (proposal): 100% on the fixed v0.1 gate across several runs; ≥90% on held-out mixed courses; flat sprint within ~5% of vanilla acceleration-adjusted time; zero lease gaps, zero health loss, no step/speed sanity violations; report human comparison.

## M2 — Interaction body (in progress; v0.2 covers the raw player-input slice)

Goal: let an agent act on the world through the same key/mouse-level surface as a player.

- Done in v0.2: edge-triggered and held attack/use, continuous mining, block placement via the current hit result, item use/eating, hotbar selection, screen open/close, block-breaking progress, attack cooldown, screen state.
- Next: inventory-screen widget interaction (click, shift-click, drag, hotbar swap), crafting via the player UI, container transfers, drop and offhand swap, shield use, nearby-item observation.
- Benchmarks: target acquisition, breaking time vs vanilla, placing a short bridge, eating under pressure, simple crafting via the player UI.
- Keep each action player-legal and bounded; no server-side `/give` shortcuts. RCON in tests is setup only.

## M3 — Perception, memory and latency

- FOV and attention model for senses; avoid reporting every block behind the player.
- Short-term block/entity memory with timestamps and confidence, so a controller can use information it saw earlier.
- Optional first-person image stream for vision models; structured senses remain available.
- Latency injection and tick-boundary tests; measure control under 50–200 ms delay.
- Observation compression and rate limits for 20 Hz use.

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

- [ ] Gap-jump controller and L4 scenarios.
- [ ] FOV filtering for senses.
- [ ] Real keyboard takeover test after lease expiry.
- [ ] Human baseline protocol and first recordings.
- [ ] Inventory-screen/GUI action API and crafting/container benchmarks.
- [ ] Automated interaction benchmark and human baselines for breaking/placement times.
- [ ] Portability notes for Minecraft versions after 26.4.1.
