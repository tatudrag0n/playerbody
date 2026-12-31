# Contributing to PlayerBody

Thanks for helping. This project is small on purpose: a player-legal movement and interaction body, a client SDK/controller, and a measurable benchmark. Contributions that sharpen those are welcome.

## Development setup

- JDK 25 (Minecraft 26.4.1 / Fabric requires it).
- Node.js 26 for the SDK and benchmark runner.
- Minecraft 26.4.1, Fabric Loader 0.20.1+, Fabric API 0.170.1+26.4.1 for live testing.

```sh
./gradlew test            # Java unit tests
./gradlew build           # compile, test, package
npm --prefix sdk install
npm --prefix sdk test
npm --prefix sdk run typecheck
```

See [benchmarks/README.md](benchmarks/README.md) for the optional live acceptance run. A dedicated test world is required; the benchmark clears an arena.

## What to change where

- `src/main/java/dev/playerbody/core/` — version-independent protocol/lease logic. Prefer adding tests here.
- `src/client/java/dev/playerbody/client/` — Minecraft/Fabric integration. Keep Minecraft access on the client thread; HTTP threads must not touch the level/player.
- `sdk/` — client, follower, CLI. Keep it runtime-dependency-free and Node 26 TypeScript-compatible.
- `benchmarks/` — scenarios, runner, raw results. New scenarios need a setup definition, success condition, metric rationale and a reproducible run.
- `docs/` — design, protocol, validation. Update the protocol doc when the wire shape changes; bump `/v0`/`protocol` for breaking changes.

## Design rules

1. **No privileged actions.** Do not add teleport, velocity/position assignment, block edits, server commands, hidden server state, or inventory/cheat shortcuts. Look and the player's own inputs are the allowed actuation surface for v0. `attack`/`use` must go through vanilla's `KeyMapping`/interaction path; hotbar selection uses the vanilla inventory slot; screen changes use the client UI. Do not call game-mode attack/use methods directly to bypass cooldowns or screen gating.
2. **No hidden senses.** New observations must come from the client player's local view and stay bounded/justifiable. Do not expose ore maps, chest contents, hidden entities or server queries.
3. **Leases stay short and bounded.** Never add a permanent input flag. New action types should have an explicit stop/expiry path.
4. **Keep the brain outside.** No model SDK, prompt, API key, or provider-specific code in the mod.
5. **Measure it.** Movement changes should include a before/after benchmark or a focused test. Do not report only the best run; keep failures.
6. **Client thread discipline.** If an HTTP handler needs game state, use `Minecraft.submit(...)` (with a timeout) or pass plain data through synchronized state. Never read `ClientLevel` from a virtual thread.
7. **Respect screen gating.** While a client screen is open, agent movement, look, slot, attack and use inputs must not apply. `close_screen` is the only interaction that works there. New UI actions need an explicit design.

## Tests and evidence

- Add a Java unit test for lease/protocol logic when possible.
- Add SDK tests for controller/CLI behavior; use synthetic observations and fake HTTP servers, not a live game.
- For live claims, record: Minecraft/Fabric/JDK/Node versions, server mode, world/arena, controller parameters, commands, and the raw JSON.
- A passing benchmark is evidence for that machine and scenario only. Phrase claims accordingly.

## Pull requests

- Keep PRs focused and explain the motivation and what was verified.
- Update docs/protocol.md, docs/design.md, docs/validation.md or docs/benchmark.md when behavior changes.
- Do not commit tokens, RCON passwords, server jars, worlds, `run/`, `sdk/node_modules/`, or personal machine paths.
- By contributing you agree that your contribution is licensed under Apache-2.0 (see LICENSE). There is no CLA.

## Reporting security issues

Please do not open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md).
