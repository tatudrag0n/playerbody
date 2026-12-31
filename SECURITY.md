# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x (Minecraft 26.4.1, Fabric) | Yes, developer preview |

## What the security boundary is

PlayerBody gives a local process control of a Minecraft player's movement. The intended boundary is:

- **Loopback only.** The HTTP server binds `127.0.0.1`; it cannot be configured to listen on another interface.
- **Bearer token.** All endpoints except `/v0/health` require the per-install token in `config/playerbody.token`. The token is generated with `SecureRandom`, compared in constant time and not logged. On POSIX it is set to owner read/write. On Windows, filesystem ACLs determine access.
- **Bounded input.** Leases are 50–1000 ms, requests are limited to 4096 bytes, JSON is parsed strictly, and all keys are cleared on lease expiry, stop, world leave, or world change.
- **No privileged Minecraft actions.** The body does not expose commands, teleports, block edits, game-mode changes, or server queries.
- **Interaction is still a body, not a sandbox.** `attack`/`use` can break or place blocks, use items, and open a screen; they go through vanilla input/cooldowns. A container screen is gated until the agent calls `close_screen`. Agent-owned attack/use state is released on lease expiry, screen open, world leave, or stop.

The token is a local secret, not an account credential. Any process running as the same OS user may be able to read it. Do not expose the port through a proxy/tunnel, do not put the token in shared logs/screenshots, and do not run a world you care about while testing an untrusted agent.

## Known non-goals / limits

- Not a sandbox for an untrusted policy: an agent can still walk into lava, fall, or do whatever the player could do.
- Not hardened against a malicious local user, a compromised Minecraft client/server, or a malicious mod.
- No authentication for `/v0/health` (it exposes only liveness/version).
- RCON is not part of the mod; the benchmark harness uses it for test-world setup. RCON must stay on loopback with a strong password and should be disabled outside tests.
- The benchmark's speed/step checks are sanity checks, not a security guarantee.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on the repository (Security → Report a vulnerability), or contact the maintainers privately if that is unavailable. Do not open a public issue with exploit details. Include affected version, reproduction steps, impact, and any suggested fix. We will acknowledge and coordinate disclosure on a best-effort basis.
