# BodyLink v0 protocol

BodyLink v0 is the local wire contract between a PlayerBody Fabric client mod and an agent-side client. It is an HTTP/1.1 JSON API bound to **127.0.0.1** only. The current implementation reports `protocol: 0` and mod version `0.1.0`.

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/v0/health` | no | Liveness and protocol version |
| GET | `/v0/state` | bearer | Current player, input lease, and senses |
| POST | `/v0/input` | bearer | Apply keys and/or a one-shot look request under a lease |
| POST | `/v0/stop` | bearer | Clear keys and pending look immediately |

The server binds to `127.0.0.1` at the configured `port` (default `8734`). It is not a LAN server. Unknown paths return 404. Wrong methods return 405 with `Allow`.

### Authentication

Every endpoint except `/v0/health` requires:

```http
Authorization: Bearer <token>
```

The token is generated on first run (32 random bytes, hex) and stored in `<config>/playerbody.token`; `<config>` is the game's config directory (`config/` under the game directory). On POSIX systems the file is set to owner read/write. The token is compared in constant time. It is never included in error bodies or logs.

A missing or wrong token returns `401` with `WWW-Authenticate: Bearer` and error code `unauthorized`.

## GET /v0/health

```json
{ "ok": true, "name": "playerbody", "version": "0.1.0", "protocol": 0 }
```

## GET /v0/state

Returns a point-in-time observation. `now_ms` is a monotonic millisecond counter from `System.nanoTime()`; it is not an epoch timestamp and has no cross-restart meaning.

When no local player is in a world:

```json
{
  "protocol": 0,
  "ok": true,
  "now_ms": 1203656,
  "connected": false,
  "input": {
    "active": false, "seq": 0, "lease_ms": 0, "remaining_ms": 0,
    "keys": { "forward": false, "back": false, "left": false, "right": false,
              "jump": false, "sneak": false, "sprint": false }
  }
}
```

When connected, `player` and `senses` are also present:

```json
{
  "protocol": 0,
  "ok": true,
  "now_ms": 1373311,
  "connected": true,
  "input": {
    "active": false, "seq": 0, "lease_ms": 0, "remaining_ms": 0,
    "keys": { "forward": false, "back": false, "left": false, "right": false,
              "jump": false, "sneak": false, "sprint": false }
  },
  "player": {
    "name": "Player361",
    "position": { "x": 10.5, "y": 201.0, "z": -3.5 },
    "velocity": { "x": 0.0, "y": 0.0, "z": 0.0 },
    "yaw": 0.0, "pitch": 0.0,
    "on_ground": true, "sprinting": false, "sneaking": false,
    "in_water": false, "underwater": false,
    "health": 20.0, "food": 20, "fall_distance": 0.0, "tick": 30,
    "half_width": 0.3, "height": 1.8, "eye_height": 1.62,
    "horizontal_collision": false, "vertical_collision": true,
    "riding": false, "spectator": false, "selected_slot": 0,
    "main_hand": { "item": "minecraft:air", "count": 0 }
  },
  "senses": {
    "dimension": "minecraft:overworld",
    "game_time": 2744,
    "origin": { "x": 10, "y": 201, "z": -4 },
    "blocks": [
      { "x": 8, "y": 200, "z": -6, "id": "minecraft:stone", "solid": true, "liquid": false }
    ],
    "entities": [
      { "id": 123, "type": "minecraft:zombie", "x": 14.2, "y": 201.0, "z": 8.5,
        "distance": 12.0, "yaw": 90.0, "pitch": 0.0 }
    ],
    "looking_at": { "kind": "block", "x": 10, "y": 200, "z": -4, "face": "up" }
  }
}
```

### `player`

| Field | Meaning |
| --- | --- |
| `name` | Player profile name |
| `position` | Feet position in world coordinates (blocks) |
| `velocity` | **Blocks per second**, derived from the previous completed tick's displacement ×20. A displacement too large to be vanilla locomotion (teleport-sized) is reported as `{0,0,0}`. |
| `yaw`, `pitch` | Degrees. Yaw 0 faces +Z, yaw 90 faces −X; pitch is −90..90 |
| `on_ground`, `sprinting`, `sneaking`, `in_water`, `underwater` | Vanilla player state |
| `health`, `food` | Current health and food level |
| `fall_distance`, `tick` | Current fall distance and player tick counter |
| `half_width`, `height`, `eye_height` | Collision box and eye geometry |
| `horizontal_collision`, `vertical_collision` | Vanilla collision flags for the last move; used for jump-on-blocked logic |
| `riding`, `spectator` | Whether the player is a passenger / a spectator |
| `selected_slot` | Hotbar index 0–8 |
| `main_hand` | `{ item: resource id, count: number }`; air has count 0 |

### `input`

`active` is true while the last accepted command's lease is live and a player is in a world. `seq` and `lease_ms` are from the most recent accepted command. `remaining_ms` is clamped at 0. When `active` is false, `keys` is always the neutral set. `seq` is a correlation/debug value, **not** an idempotency key: a lower or repeated `seq` is accepted.

### `senses`

- `dimension` — resource id of the client level's dimension.
- `game_time` — client level clock value (`getOverworldClockTime()`), not necessarily world age.
- `origin` — the player's block position.
- `blocks` — non-air blocks inside the configured scan box (`sense_radius` horizontally, `sense_vertical` vertically). Each entry is `{x,y,z,id,solid,liquid}`. `solid` means a non-empty collision shape. A block is included only if a ray from the player's eye to the block centre either misses or first hits that same block; a wall therefore hides blocks behind it. The scan is not FOV-limited. Unloaded/air positions are omitted.
- `entities` — alive, non-invisible entities other than the player, within `entity_radius` blocks, with an unobstructed client raycast from eye to eye. Sorted by distance and capped at `max_entities`. Each entry is `{id, type, x, y, z, distance, yaw, pitch}`. No health, equipment, or inventory is included.
- `looking_at` — the client's current hit result: `null`, `{kind:"block", x, y, z, face}` or `{kind:"entity", id}`.

The observation is built on the Minecraft client thread; the HTTP handler waits for it (2 s timeout). No server query is issued. The scan is short-range and intentionally bounded, but the client is still authoritative for its own view of the world.

## POST /v0/input

Requires `Content-Type: application/json`. Body limit is 4096 bytes. Unknown fields are rejected, so typos fail loudly instead of silently doing nothing.

```json
{
  "seq": 42,
  "lease_ms": 250,
  "keys": { "forward": true, "back": false, "left": false, "right": false,
            "jump": false, "sneak": false, "sprint": true },
  "look": { "yaw": 90.0, "pitch": 10.0 }
}
```

| Field | Required | Rules |
| --- | --- | --- |
| `seq` | yes | Integer ≥ 0. Echoed in the response. Not deduplicated. |
| `lease_ms` | no | Integer 50–1000; default 250. The whole input state expires at `now + lease_ms`. |
| `keys` | no | Object of optional booleans: `forward`, `back`, `left`, `right`, `jump`, `sneak`, `sprint`. Missing = false. Opposite directions cancel. This is the complete held-key state for the new lease. |
| `look` | no | Object with numeric `yaw` and `pitch`. Yaw is wrapped; pitch is clamped to −90..90. Applied once on the next client tick. Omit it to leave the view alone. |

Accepted response:

```json
{ "ok": true, "accepted_seq": 42, "lease_remaining_ms": 250 }
```

Semantics:

- Accepting a command replaces the held-key set and extends the lease from now. The keys remain active across ticks until the lease expires or another command replaces them.
- A `look` is a **one-shot absolute target**, not a continuously held rotation. If two commands arrive before the next client tick, the later command's look wins. A command without `look` discards an unapplied look from an earlier command.
- Once the lease expires, the mod's `VirtualInput` falls back to vanilla keyboard handling. A human at the keyboard can take over without any action. This is a safety property; agents should send at about 20 Hz with a 250 ms lease or similar.
- If no local player is in a world, the endpoint returns `409` with code `not_in_world`. The race between `state` and `input` is reported the same way; retry after a new state.
- `POST /v0/stop` is immediate and does not need a JSON body. It clears keys and pending look; `seq`/`lease_ms` remain as historical values. It does not disconnect the player.

## Error responses

```json
{ "ok": false, "error": { "code": "invalid_lease", "message": "lease_ms must be between 50 and 1000" } }
```

| HTTP | Typical codes |
| --- | --- |
| 400 | `invalid_json`, `invalid_request`, `missing_field`, `invalid_field`, `invalid_seq`, `invalid_lease`, `invalid_keys`, `unknown_field`, `invalid_look` |
| 401 | `unauthorized` |
| 404 | `not_found` |
| 405 | `method_not_allowed` |
| 409 | `not_in_world` |
| 413 | `payload_too_large` |
| 415 | `unsupported_media_type` |
| 500 | `state_failed`, `internal_error` |
| 503/504 | `interrupted`, `state_timeout` |

Validation is strict: unknown keys in the root, `keys`, or `look` objects are rejected; booleans must be JSON booleans; numbers must be finite; `seq` and `lease_ms` must be integers. `pitch` outside −90..90 is clamped rather than rejected. Yaw is wrapped to the −180..180 range.

## Versioning and compatibility

The `/v0/` prefix and numeric `protocol` field are the compatibility boundary. Additive JSON fields are allowed within v0; clients should ignore fields they do not know. Removing or changing the meaning of a field requires a new protocol version. The current Java mod targets Minecraft 26.4.1 specifically; the wire protocol is independent of the Minecraft version.

## Transport examples

```sh
TOKEN=$(cat ~/.minecraft/config/playerbody.token)
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8734/v0/state

curl -X POST http://127.0.0.1:8734/v0/input \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"seq":1,"lease_ms":250,"keys":{"forward":true,"sprint":true},"look":{"yaw":0,"pitch":0}}'

curl -X POST -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8734/v0/stop
```

See [sdk/src/types.ts](../sdk/src/types.ts) for the TypeScript view of the same shapes.
