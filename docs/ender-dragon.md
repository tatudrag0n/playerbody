# Ender Dragon defeat (v0.8.0)

On 2027-01-01, the PlayerBody agent (`Player30`) defeated a real Ender Dragon in the live `minecraft:the_end` dimension of the local test server. The kill was verified from the server, not only from the controller report.

## Verified result

- Server log, 2027-01-01 19:37:37: `Player30 has made the advancement [Free the End]` (also `[Monster Hunter]`).
- RCON after the kill: `execute in minecraft:the_end if entity @e[type=minecraft:ender_dragon]` -> `Test failed` (no dragon).
- RCON after the kill: no end crystals remain.
- Final controller report: `benchmarks/results/dragon-fight-7.json` — `victory: true`, `reason: dragon_killed`, `duration_ms: 213425`, `health: 11.006671`, `heal_episodes: 4`.
- Server-side evidence summary: `benchmarks/results/dragon-victory-evidence.json`.

## How the fight was set up

The End is a real generated End island. The following setup was applied with RCON before the fight; combat actions (crystal shooting, dragon damage, golden-apple healing) were performed through BodyLink by the agent.

- Force-loaded the central End chunks (`forceload add -64 -64 64 64`).
- Built an end-stone platform at y=70 from x,z = -60..60, then teleported `Player30` to (0.5, 71, 0.5).
- Cleared the 10 obsidian pillar columns (9x9 around each crystal, y=71..110) and removed temporary high platforms so the agent could walk on the platform and see the floating crystals.
- Gave the agent a Power V + Infinity bow (slot 0), a Sharpness V netherite sword (slot 1), 64 golden apples (slot 2), 64 arrows (slot 3), a totem of undying (offhand), and full Protection IV netherite armor (Feather Falling IV boots).
- Set the End spawnpoint to (0, 71, 0) and healed/saturated the player.

This is an arena-modified fight: the natural terrain and pillars were flattened/cleared, and the End was force-loaded. The crystals and the Ender Dragon were real entities in the real End dimension. The fight was not completed in a single uninterrupted script invocation: the crystal phase and damage phase were resumed across multiple `dragon.ts` runs while the same world and dragon persisted.

## Controller

`benchmarks/dragon.ts` uses `CombatFollower` with:

- `targetTypes: ['minecraft:ender_dragon']` for the main dragon (dragon parts are excluded).
- `targetPassiveTypes: ['minecraft:end_crystal']` and `targetPriority: ['minecraft:end_crystal']` so crystals are destroyed before the dragon is attacked.
- Bow aiming with `bowLeadFactor` (default 1), arrow speed/gravity options, and golden-apple healing below 10 HP.
- `WaypointFollower` patrol to crystal vantages at radius factors 0.6, 0.8, 1.0 and 0.4 of each remaining crystal. This was needed because some crystals were outside observation/line-of-sight from the center.
- RCON is used only for setup, health/crystal/dragon queries, and victory detection.

Useful invocation:

```powershell
node benchmarks/dragon.ts --timeout-ms 300000 --out benchmarks/results/dragon-fight-7.json
```

## Honest limits

- The arena was heavily prepared with commands; natural End traversal and natural pillar climbing were not tested.
- The fight was resumed across runs. The final 213.4 s run started with 0 crystals and the dragon already damaged; earlier runs destroyed the crystals and reduced the dragon to 136 HP. The full fight from 200 HP to 0 took several runs and several timeout iterations.
- The report's `dragon_attack_clicks`/`crystal_attack_clicks` fields count melee attack clicks only; bow draws use `use`, so those fields read 0 in the victory report. Dragon health logging (`dhp`) in the run log is the useful damage signal.
- The agent was knocked around by the dragon; one manual recenter teleport was used during the successful run. This is not a clean no-intervention benchmark yet.
- `end_crystals: -1` in the report is the script's sentinel when the post-victory crystal query fails/returns no entities; the direct RCON check confirmed no crystals remain.
