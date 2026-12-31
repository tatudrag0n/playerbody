# Prior art and positioning

PlayerBody is not the first way to let software play Minecraft. This page records the adjacent projects that shaped the design and what this project does differently. Links were checked on 2026-12-31.

## Neighbours

| Project | What it is | Relation to PlayerBody |
| --- | --- | --- |
| [Mineflayer](https://github.com/PrismarineJS/mineflayer) | Node.js Minecraft Java protocol bot library, with plugins for pathfinding, mining, crafting, combat and more. Its README lists support from 1.8 through 26.1 at the time of writing. | Headless and multi-agent friendly. It reimplements client physics/prediction and exposes higher-level bot methods. PlayerBody instead uses the actual Minecraft client and its own `LocalPlayer` movement path. |
| [Baritone](https://github.com/cabaletta/baritone) | Client-side pathfinding, mining, building and movement automation for Minecraft Java. | Strong high-level movement, but it is a planner/automation system rather than a small player-input API. It has its own world model and action layer. PlayerBody v0 deliberately stops at the player's keys and look. |
| [MineBot](https://github.com/qWaitCrypto/MineBot) | A 2026 survival-agent project: Python agent + fast decision layer + Fabric client body + patched Baritone, targeting Minecraft 26.1.2. | Shares the “real client body” choice. It is a full survival-agent stack; PlayerBody is a smaller, model-neutral body/benchmark layer that can sit under such a stack. |
| [Minecraft Agent Body](https://github.com/several-dozen-lizards/minecraft-agent-body) | Model-neutral Mineflayer-controlled body via MCP or a loopback JSON adapter, with named actions (`goto`, `dig`, `place`, `craft`, `attack`, etc.). | Similar body/brain separation and safety intent. It uses Mineflayer and high-level named actions; PlayerBody uses the client and raw player inputs, with an explicit movement benchmark. |
| [MineAgent](https://github.com/CuteTenshii/MineAgent), [mineagen](https://github.com/aGamingGod1234/mineagen), [minecraft-mcp](https://github.com/dgurney/minecraft-mcp) and similar 2026 Fabric projects | Client mods exposing an MCP server or tools inside a live Minecraft client. | They demonstrate demand for agent-native clients. Their surface is typically named tools (walk to, mine, craft, etc.). PlayerBody focuses on the lower, player-equivalent input layer and on measurable locomotion. |
| [MineDojo](https://github.com/MineDojo/MineDojo) / [MineRL](https://github.com/minerllabs/minerl) / Voyager-style agents | Research environments and LLM agents for Minecraft tasks. | They define tasks and learning/planning layers. PlayerBody is an embodiment layer and can provide an alternative body/benchmark for such work. |

## What is intentionally different

1. **Key-level, player-legal actuation.** The contract is the seven keyboard flags plus look, not a list of abilities such as “goto” or “mine”. There is no teleport, noclip, block setter, or server command. High-level controllers live outside the body.
2. **Short leases and automatic human fallback.** Every input command expires. This is a small safety property that matters for LLM latency, crashes, and a human wanting the keyboard back. `POST /v0/stop` is explicit; expiry is automatic.
3. **Bounded, raycast-filtered senses.** Nearby blocks and entities are filtered by the client's line of sight and capped by config. This is a step beyond handing an agent server state or a full world map; it is not yet a model of human FOV or memory.
4. **Movement as a measured artifact.** The repository contains the arena definitions, RCON setup, controller parameters, raw JSON metrics, and anti-cheat-style sanity checks (max step per tick, max speed, lease gaps, health loss). This makes “player-like movement” discussable instead of only demonstrative.
5. **Small and model-neutral.** No LLM, prompt, API key, or planner is bundled. The TypeScript SDK is optional; the wire protocol is language-neutral.

## What we borrow

- The body/brain separation and model neutrality seen in the MCP-body projects.
- The “join as a normal player, no server mod” property of Fabric client bodies.
- The value of a small safe action surface and bounded coordinates from existing agent-body work.
- Vanilla speed and physics as the reference: walking 4.317 m/s and sprinting 5.612 m/s are the usual player movement benchmarks.

## What we do not claim

PlayerBody is not the first Minecraft agent body, the first Fabric agent mod, the first movement benchmark, or a complete survival agent. The intended niche is a small, auditable, player-legal movement body with leases and reproducible measurements — useful as a common baseline for controllers, learned policies and LLM agents.
