# PlayerBody PvP duels (v0.6.1)

Breadth work after v0.6.1 (bow, stages, enchanted gear, potions) is recorded in [pvp-breadth.md](pvp-breadth.md).

`v0.6.0` adds a player-vs-player path: two real Minecraft clients, each with BodyLink, can fight each other while an SDK controller drives the agent. The same runner can leave the second client to a human (`--human-opponent`).

## What is new

- `CombatFollower({ targetPlayers: true })` treats other players as targets. Players are `minecraft:player` entities with `hostile: false`; without this option they remain ignored.
- `senses.entities` now reports `blocking` and `using_item` for living entities, so the controller can see an opponent's raised shield or item use. This was checked live: the agent saw the opponent with `blocking: true, using_item: true` while the opponent held a shield.
- `shieldBetweenAttacks: true` keeps an off-hand shield raised between attacks. The controller lowers it for one full tick before clicking: vanilla ignores entity attacks while a shield is still in use. Without that one-tick release the shield prevents the agent's own damage.
- Strafing flips direction when the player reports `horizontal_collision`, which helps in the arena corners.
- **Golden apple healing (v0.6.1):** `healBelow`, `healSlot`/auto-find, `healItem`, `healDurationMs` and `healRetreat` let `CombatFollower` select a golden apple, back away and hold `use`, then return to the previous weapon slot. The PvP loadout can put apples in a hotbar slot.
- `benchmarks/pvp.ts` runs a two-client duel, sets up the arena and loadout through RCON, drives both clients for scripted sparring, or only the agent for `--human-opponent`. `--wait-for-human` arms the human match: it waits until the opponent moves or looks before starting the 2.5 s countdown.

## Match rules used for validation

- **Arena:** 27×27 stone floor at `y=200` (25×25 interior), walls through `y=204`, roof at `y=205`; built around `x=-3..23, z=-13..13`.
- **Start:** agent `(10.5, 201, -6.5)` facing +Z; opponent `(10.5, 201, 6.5)` facing −Z. Distance 13 blocks.
- **Settings:** normal difficulty, midnight, `pvp true`, no natural mob spawns, `keepInventory true`, `immediateRespawn true`.
- **Default loadout:** full iron armor, shield in the off-hand. Main hand is an iron sword, except `duel_axe` where the agent gets an iron axe to break the opponent's shield. No golden apples, potions or bows.
- **Round:** first player to die loses; the server `pbpvp_deaths` death-count scoreboard and player health confirm the result. The runner resets both players and gear for each round.

## Scenarios and results

Final v0.6.0 validation used two clients (`Player53` on port 8734 and `PvPOpponent` on port 8735), both reporting `version: "0.6.0"`. Reports are in [`benchmarks/results/`](../benchmarks/results/).

| Scenario | Agent | Opponent | Result |
| --- | --- | --- | ---: |
| `duel_axe` **(recommended)** | iron axe + shield, strafes, shield between attacks | iron sword + shield, strafes, shield between attacks | **5/5 agent wins** |
| `duel_basic` | iron sword + shield, strafes, shield between attacks | iron sword, approaches and attacks only | **5/5 agent wins** |
| `duel_shield` | iron sword + shield, both shield/strafe | iron sword + shield, both shield/strafe | 1/3 agent wins |
| `duel_axe_mirror` | iron axe + shield | iron axe + shield | 2/3 agent wins |
| `duel_axe_heal` | axe + shield, 3 golden apples, heal below 8 | same | 1/3 final (3/6 incl. dev) |
| `duel_axe_crit` | axe profile + critical jumps | axe mirror profile | 0/3 agent wins |
| `duel_axe_no_strafe` | axe profile without strafing | axe mirror profile | 2/3 agent wins |

Final reports: [`pvp-final-axe-v0.6.0.json`](../benchmarks/results/pvp-final-axe-v0.6.0.json) and [`pvp-final-basic-v0.6.0.json`](../benchmarks/results/pvp-final-basic-v0.6.0.json). Healing reports: final [`pvp-final-axe-heal-v0.6.1.json`](../benchmarks/results/pvp-final-axe-heal-v0.6.1.json) (1/3, 13.56–46.72 s) and earlier [`pvp-dev-axe-heal-v0.6.0.json`](../benchmarks/results/pvp-dev-axe-heal-v0.6.0.json) (2/3, 52.39–54.59 s). Combined across both runs: 3/6 — no measured advantage over the no-heal axe mirror.

| Final run | Rounds | Agent wins | Agent deaths | Time | Agent health left |
| --- | ---: | ---: | ---: | ---: | ---: |
| `duel_axe` | 5 | **5** | 0 | 12.47–16.84 s | 4.4–17.9 (avg 10.2) |
| `duel_basic` | 5 | **5** | 0 | 7.16–8.58 s | 13.8–20.0 (avg 17.5) |

Across the two final suites the agent won **10/10** rounds and never died. The recommended axe profile is not unbeatable: in the axe mirror it won 2/3, the sword shield mirror 1/3, and adding critical jumps made it worse (0/3). The actual human match was played on 2027-01-01; see [First human duel](#first-human-duel-2027-01-01).

## Golden apple healing

The controller can now heal with a golden apple when health is at or below `healBelow`. It auto-finds `healItem` (default `minecraft:golden_apple`) in the observed `hotbar`, sends `select_slot`, backs away with `use` held for `healDurationMs` (default 1800 ms), then sends `select_slot` for the previous slot and resumes combat. `healSlot` can pin the slot; `healRetreat` controls backing away. The scenario `duel_axe_heal` gives both players three golden apples and uses the same axe/shield profile on both sides. The v0.6.1 final was 1/3 and the earlier v0.6.0 development run was 2/3 (3/6 combined), the same rough rate as the no-heal axe mirror; healing is an available capability, not a measured advantage over an equally equipped opponent. This needs hotbar observation and does not work if the apple is missing.

## First human duel (2027-01-01)

The user controlled `PvPOpponent` in a live duel. The first test gave the agent an iron axe and the user an iron sword; the user rejected that as unfair and it is not counted ([report](../benchmarks/results/pvp-human-live-duel-axe-vs-sword.json)). After fixing arena lighting, the 180 s timeout, the full-health start check and allowing a moving human start, the fair mirror used an iron axe + shield for both players with full iron armor. Both started at 20.0 health. The agent won in **7.69 s** with **8.4 health left**; the opponent died. The server log records `PvPOpponent was slain by Player30`. Report: [`pvp-human-live-duel-mirror.json`](../benchmarks/results/pvp-human-live-duel-mirror.json). A five-round same-loadout rematch series followed: **agent 4, user 1**, with every round starting at 20.0/20.0 health. Round 4 was the user win (agent died in 4.70 s with the user at 12.4 health); the other rounds were agent wins (7.44–17.66 s). Report: [`pvp-human-live-series5.json`](../benchmarks/results/pvp-human-live-series5.json). This is one mirror match plus a five-round series, not a broad human baseline. The run also required `time set day` plus ceiling light blocks, because the original arena was dark.

## Reproduce

Start the Minecraft server and two dev clients. The first client uses BodyLink on `127.0.0.1:8734`; the second uses a separate game directory (`run-pvp2`) with `port=8735`, the same token, and a different username (`PvPOpponent`). Both need `pauseOnLostFocus:false`. See [benchmarks/README.md](../benchmarks/README.md) for the two-client launch details.

```sh
# scripted sparring: agent (8734) vs second client (8735)
node benchmarks/pvp.ts --scenario duel_axe --rounds 5 --scripted-opponent \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt \
  --out benchmarks/results/pvp-final-axe.json

# human opponent: the agent is driven, PvPOpponent is left to a person
node benchmarks/pvp.ts --scenario duel_axe --rounds 1 --human-opponent \
  --wait-for-human --ready-timeout-ms 1800000 \
  --token-file run/config/playerbody.token \
  --rcon-password-file ./rcon-password.txt

node benchmarks/pvp.ts --list
```

Scripted mode now requires `--scripted-opponent`, so a runner cannot silently take over a human client. `--human-opponent` closes any screen and equips both clients. By default it waits 2.5 s for the person to focus the `PvPOpponent` window, then starts. With `--wait-for-human` it instead waits until the opponent client changes position, yaw or pitch (or the `--ready-timeout-ms` limit, default 300000, expires), then prints that activity was detected and starts the 2.5 s countdown. A smoke test confirmed that a BodyLink look change releases the gate; the runner then completed a duel. It does not send any input to the opponent client. Use the same keyboard/mouse controls as normal Minecraft. The runner stops both clients and reports the winner when a player dies or the timeout expires.

## Limits

PvP is a first developer-preview pass: the validated opponents are scripted bots plus one human mirror match, not a broad human baseline. Healing/golden apples, potions, bows and projectiles, sprint-reset combos, axe/sword weapon switching, elytra, tridents and team fights are not modeled. The arena is flat and enclosed and both sides use a fixed iron loadout. A real player can use any legal Minecraft tactic unless the match rules above are agreed beforehand.
