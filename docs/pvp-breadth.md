# PvP breadth (v0.7.0)

This page records the post-v0.6.1 breadth work: new stages, a bow policy, sword-only opening timing, dynamic weapon switching, and advanced item loadouts. It is not a claim that the agent beats the user in every situation; the honest human record is below.

## Stages

`benchmarks/pvp.ts --stage ID` selects the arena. All stages start both players at 20.0 health after saturation and healing.

- `iron_arena` — the original closed 25×25 interior with ceiling lights.
- `pillars` — same arena plus four 3-high stone pillars at (4,−4), (16,−4), (4,4), (16,4).
- `open_sky` — the same floor and walls without the roof or light blocks; time is day.
- `blocks` — the closed arena plus a central 5×2 stone wall and four scattered stone blocks.

Stage geometry is defined in `PVP_STAGES` in `benchmarks/pvp.ts`; the stage id is included in reports.

## Bow

`CombatFollower` has `bowSlot`, `bowMinDistance`, `bowDrawMs`, `bowCooldownMs`, `bowArrowSpeed`, and `bowGravity`. At range it selects the bow, holds use for the draw, releases to fire, leads the target using `velocity`, and compensates for arrow drop. Inside `bowMinDistance` it selects the melee `weaponSlot`. A test caught an inverted pitch sign and a setup bug where the bow was written into the wrong hotbar slot; both were fixed.

| Isolated scripted test | Result | Report |
| --- | ---: | --- |
| `bow_practice` — bow/melee hybrid vs stationary full-iron target | 1/1, 7.79 s, opponent took 16.9 damage | `pvp-dev-bow-practice1d-isolated-v0.6.1.json` |
| `bow_hybrid` — bow+sword vs active shield-strafing sword | 2/3 | `pvp-dev-bow-hybrid3-isolated-v0.6.1.json` |
| human `bow_mirror` on `open_sky` | loss, 14.48 s, opponent at 20.0 | `pvp-human-gauntlet-open-bow.json` |
| human `duel_tipped_bow` (poison arrows) on `open_sky` | loss, 15.56 s, opponent at 20.0 | `pvp-human-gauntlet-tipped-bow-open.json` |

## Sword opening timing and dynamic switching

`avoidBlockedAttacks: true` makes a sword-only controller wait while the target's observed shield is up instead of clicking into it. Isolated scripted sword+shield mirror: **5/5** (previous no-wait profile was 1/3). A human `duel_shield_wait` match on `pillars` was still lost 7.18 s (agent 0, opponent 20).

`weaponSlot` + `shieldBreakerSlot` switch between a primary weapon and an axe while `target.blocking` is true. Isolated sword+axe scenario `duel_switch` was **2/3**; a no-shield sword mirror was **2/3**. Both are experimental, not dominant.

## Advanced loadouts

Loadout item strings accept item components. Tested on 26.4.1:

- `minecraft:iron_axe[enchantments={"minecraft:sharpness":5}]`
- `minecraft:iron_chestplate[enchantments={"minecraft:protection":4}]`
- `minecraft:shield[enchantments={"minecraft:unbreaking":3}]`
- `minecraft:potion[potion_contents={potion:"minecraft:strong_healing"}]`
- `minecraft:tipped_arrow[potion_contents={potion:"minecraft:strong_poison"}]`
- `minecraft:splash_potion[potion_contents={potion:"minecraft:strong_healing"}]` (count 1; splash potions do not stack)

Loadout fields include `secondary`, `arrows`, `arrowItem`, `extraItems`, and `goldenApples`. `healItem` can be a potion; `healDurationMs` is short for instant-use items. The scenario `duel_enchanted_potions` gives both players Sharpness V axes, Protection IV armor, an Unbreaking shield, and two drinkable strong healing potions; the agent heals below 8 health.

**First win of the human breadth challenge:** `duel_enchanted_potions` on `pillars`, 36.68 s, agent health 11.0, opponent 0, agent attacks 20, damage taken 16.35, both started at 20.0. Report: `pvp-human-gauntlet-enchanted-potions-pillars.json`.

## Honest human record

| Human match | Result |
| --- | --- |
| axe mirror, 2 attempts | losses 9.60 s and 8.69 s |
| `duel_shield_wait` on `pillars` | loss 7.18 s, opponent at 20.0 |
| `bow_mirror` on `open_sky` | loss 14.48 s, opponent at 20.0 |
| `duel_tipped_bow` on `open_sky` | loss 15.56 s, opponent at 20.0 |
| `duel_enchanted_potions` on `pillars` | **win 36.68 s**, agent health 11.0 |
| `duel_enchanted_potions` on `iron_arena` | loss 41.68 s, opponent 13.5 |
| `duel_enchanted_potions` on `blocks` | loss 28.80 s, opponent 5.8 |
| `duel_enchanted_potions` on `open_sky` | loss 34.65 s, opponent 4.9 |
| `duel_enchanted_potions` on `pillars` (repeat) | loss 26.77 s, opponent 8.7 |
| `duel_enchanted_potions_crit` (critical jumps) on `pillars` | loss 33.46 s, opponent 13.9 |
| same critical scenario, with critical-attack counter | loss 39.21 s; opponent min health 17.24 (2.76 damage) then healed to 20.0; 4 attacks, **4 critical attacks** |
| critical scenario with `attackCooldownThreshold: 0.85` | loss 34.40 s; opponent 16.5 (3.53 damage); 6 attacks, **6 critical attacks** |

The user asked for wins in varied situations; that is not yet achieved. The one advanced-gear win is recorded, but the axe, sword-shield, bow, and tipped-bow scenarios are still human losses. Potions are limited to healing; crossbow, trident, mace, harming potions, and sprint-reset combos are not modeled.

## Safety

Scripted runs now require `--scripted-opponent`; without it the runner refuses to control the opponent. Human runs use `--human-opponent` and `--wait-for-human`. Scripted validation should use a separate server/game directory and must not use the user's PvPOpponent client.
