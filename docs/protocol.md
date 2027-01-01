# BodyLink v0 protocol

BodyLink v0 is the local wire contract between a PlayerBody Fabric client mod and an agent-side client. It is an HTTP/1.1 JSON API bound to **127.0.0.1** only. The current implementation reports `protocol: 0` and mod version `0.8.0`. The v0.2.0 release added additive interaction fields; v0.3.0 added parkour controllers and benchmark tooling in the SDK; v0.4.0 added entity hitbox/hostility/velocity fields; v0.5.0 added creeper fuse swelling/ignited fields and the optional `sense_fov` cone; v0.6.0 adds living-entity `blocking`/`using_item` fields for PvP. The endpoints and existing field meanings are unchanged.

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/v0/health` | no | Liveness and protocol version |
| GET | `/v0/state` | bearer | Current player, input lease, senses and screen state |
| POST | `/v0/input` | bearer | Apply held keys and one-shot look/slot/close requests under a lease |
| POST | `/v0/stop` | bearer | Clear keys and pending one-shot requests immediately |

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
{ "ok": true, "name": "playerbody", "version": "0.8.0", "protocol": 0 }
```

## GET /v0/state

Returns a point-in-time observation. `now_ms` is a monotonic millisecond counter from `System.nanoTime()`; it is not an epoch timestamp and has no cross-restart meaning.

When no local player is in a world:

```json
{
  "protocol": 0,
  "ok": true,
  "now_ms": 1203656,
  "screen_open": true,
  "connected": false,
  "input": {
    "active": false, "seq": 0, "lease_ms": 0, "remaining_ms": 0,
    "keys": { "forward": false, "back": false, "left": false, "right": false,
              "jump": false, "sneak": false, "sprint": false,
              "attack": false, "use": false }
  }
}
```

`screen_open` reports whether a client screen is open; at the title screen it can be true while `connected` is false. `screen_type` is a simple class name (for example `ContainerScreen`) when a screen is open and is omitted/null otherwise.

When connected, `player` and `senses` are also present:

```json
{
  "protocol": 0,
  "ok": true,
  "now_ms": 1373311,
  "screen_open": false,
  "connected": true,
  "input": {
    "active": false, "seq": 0, "lease_ms": 0, "remaining_ms": 0,
    "keys": { "forward": false, "back": false, "left": false, "right": false,
              "jump": false, "sneak": false, "sprint": false,
              "attack": false, "use": false }
  },
  "player": {
    "name": "Player836",
    "position": { "x": 10.5, "y": 201.0, "z": -3.5 },
    "velocity": { "x": 0.0, "y": 0.0, "z": 0.0 },
    "yaw": 0.0, "pitch": 30.0,
    "on_ground": true, "sprinting": false, "sneaking": false,
    "in_water": false, "underwater": false,
    "health": 20.0, "food": 20, "fall_distance": 0.0, "tick": 30,
    "half_width": 0.3, "height": 1.8, "eye_height": 1.62,
    "horizontal_collision": false, "vertical_collision": true,
    "riding": false, "spectator": false, "selected_slot": 0,
    "main_hand": { "item": "minecraft:stone", "count": 16 },
    "off_hand": { "item": "minecraft:air", "count": 0 },
    "attack_strength": 1.0,
    "hotbar": [
      { "slot": 0, "item": "minecraft:stone", "count": 16 },
      { "slot": 1, "item": "minecraft:dirt", "count": 16 },
      { "slot": 2, "item": "minecraft:golden_apple", "count": 4 },
      { "slot": 3, "item": "minecraft:diamond_pickaxe", "count": 1 },
      { "slot": 4, "item": "minecraft:air", "count": 0 },
      { "slot": 5, "item": "minecraft:air", "count": 0 },
      { "slot": 6, "item": "minecraft:air", "count": 0 },
      { "slot": 7, "item": "minecraft:air", "count": 0 },
      { "slot": 8, "item": "minecraft:air", "count": 0 }
    ],
    "using_item": { "active": false },
    "breaking": { "active": false, "progress": 0.0 }
  },
  "senses": {
    "dimension": "minecraft:overworld",
    "game_time": 2744,
    "origin": { "x": 10, "y": 201, "z": -4 },
    "blocks": [
      { "x": 10, "y": 200, "z": -1, "id": "minecraft:stone", "solid": true, "liquid": false }
    ],
    "entities": [],
    "looking_at": { "kind": "block", "x": 10, "y": 200, "z": -1, "face": "up" }
  }
}
```

### Top-level screen fields

| Field | Meaning |
| --- | --- |
| `screen_open` | True while any client screen (container, inventory, chat, pause, title) is open. |
| `screen_type` | Simple class name of the open screen (for example `ContainerScreen`); omitted or null when none. |

While `screen_open` is true, agent movement, look, hotbar selection, attack and use inputs are suspended. The lease can still be accepted (`input.active` may be true), and the keys snapshot still reports what was requested; the client simply does not apply those inputs. Use `close_screen: true` to close the screen. Movement/look/slot/attack/use apply again once it closes.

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
| `main_hand`, `off_hand` | `{ item: resource id, count: number }`; air has count 0 |
| `hotbar` | Nine entries `{slot, item, count}` for hotbar slots 0–8 |
| `attack_strength` | Vanilla attack cooldown scale, 0..1 |
| `using_item` | `{active:false}` or `{active:true, item:{item,count}, remaining_ticks, ticks_used}` while a held use is in progress |
| `breaking` | `{active, progress}`; when active also `x`, `y`, `z` of the block being broken. `progress` is 0..1. |

### `input`

`active` is true while the last accepted command's lease is live and a player is in a world. `seq` and `lease_ms` are from the most recent accepted command. `remaining_ms` is clamped at 0. When `active` is false, `keys` is always the neutral set. `seq` is a correlation/debug value, **not** an idempotency key: a lower or repeated `seq` is accepted. The keys object has all nine fields: the seven movement keys plus `attack` and `use`.

### `senses`

- `dimension` — resource id of the client level's dimension.
- `game_time` — client level clock value (`getOverworldClockTime()`), not necessarily world age.
- `origin` — the player's block position.
- `blocks` — non-air blocks inside the configured scan box (`sense_radius` horizontally, `sense_vertical` vertically; defaults 5 and 4, both 1–8; `sense_fov` is an optional 30–360° view cone, default 360 = off). Each entry is `{x,y,z,id,solid,liquid}`. `solid` means a non-empty collision shape. A block is included only if a ray from the player's eye to the block centre either misses or first hits that same block; a wall therefore hides blocks behind it. The optional `sense_fov` cone filters both blocks and entities; default 360° is off. Unloaded/air positions are omitted.
- `entities` — alive, non-invisible entities other than the player, within `entity_radius` blocks, with an unobstructed client raycast from eye to eye. Sorted by distance and capped at `max_entities`. Each entry is `{id, type, x, y, z, distance, yaw, pitch, width, height, eye_height, hostile, velocity}`. `width`/`height`/`eye_height` are the client-visible hitbox dimensions, `hostile` is true for Minecraft's Enemy category, and `velocity` is the previous completed tick's displacement ×20 (teleport-sized displacement is reported as zero). Optional fields: `swelling` and `ignited` for creepers; `blocking` and `using_item` for living entities (v0.6.0; other players included). No health, equipment, or inventory is included.
- `looking_at` — the client's current hit result: `null`, `{kind:"block", x, y, z, face}` or `{kind:"entity", id}`. The crosshair target is refreshed on the client tick, including when the window is not rendering at full rate.

The observation is built on the Minecraft client thread; the HTTP handler waits for it (2 s timeout). No server query is issued. The scan is short-range and intentionally bounded, but the client is still authoritative for its own view of the world.

## POST /v0/input

Requires `Content-Type: application/json`. Body limit is 4096 bytes. Unknown fields are rejected, so typos fail loudly instead of silently doing nothing.

```json
{
  "seq": 42,
  "lease_ms": 250,
  "keys": { "forward": true, "back": false, "left": false, "right": false,
            "jump": false, "sneak": false, "sprint": true,
            "attack": false, "use": false },
  "look": { "yaw": 90.0, "pitch": 10.0 },
  "select_slot": 0,
  "close_screen": false
}
```

| Field | Required | Rules |
| --- | --- | --- |
| `seq` | yes | Integer ≥ 0. Echoed in the response. Not deduplicated. |
| `lease_ms` | no | Integer 50–1000; default 250. The whole input state expires at `now + lease_ms`. |
| `keys` | no | Optional booleans: `forward`, `back`, `left`, `right`, `jump`, `sneak`, `sprint`, `attack`, `use`. Missing = false. Opposite directions cancel. This is the complete held-key state for the new lease. |
| `look` | no | Object with numeric `yaw` and `pitch`. Yaw is wrapped; pitch is clamped to −90..90. One-shot absolute target on the next client tick. |
| `select_slot` | no | Integer 0–8. One-shot hotbar selection request. If omitted, an already pending selection is left untouched. |
| `close_screen` | no | Boolean. `true` queues a one-shot request to close the current client screen. False/omitted has no effect. |

Accepted response:

```json
{ "ok": true, "accepted_seq": 42, "lease_remaining_ms": 250 }
```

### Semantics

- Accepting a command replaces the held-key set and extends the lease from now. The keys remain active across ticks until the lease expires or another command replaces them. Send state→input at about 20 Hz with a 250 ms lease.
- `look` is a **one-shot absolute target**, not a continuously held rotation. If two commands arrive before the next client tick, the later command's look wins. A command without `look` discards an unapplied look from an earlier command.
- `select_slot` and `close_screen` are one-shot requests. They persist until consumed by a client tick (or the lease ends); omitted fields do not cancel them. A later `select_slot` replaces an earlier pending one. `look` and `select_slot` are discarded without effect while a screen is open; `close_screen` works while a screen is open.
- **`attack` is the left mouse button; `use` is the right mouse button.** They are held flags, fed into the same vanilla `KeyMapping` interaction path that handles a human's mouse. `attack` starts swinging/mining/attacking and continues block breaking while held; `use` uses/places/eats/opens and repeats under vanilla's own use cooldown. Release them (a command without the flag, or lease expiry) to stop. A short press can be a single click; use a short lease or send a release if you want exactly one click.
- **Interaction feedback is in the observation:** `looking_at` for the target, `attack_strength` for attack cooldown, `using_item` while using an item, `breaking` for block-breaking progress, and `hotbar`/`selected_slot`/`main_hand` for what is held.
- While `screen_open` is true, movement, look, slot selection, attack and use are not applied. `close_screen: true` is the way out; `screen_type` tells you what opened.
- Once the lease expires, the mod releases agent-owned keys and attack/use state and falls back to vanilla keyboard/mouse handling. A human at the keyboard can take over without any action. This is a safety property.
- If no local player is in a world, the endpoint returns `409` with code `not_in_world`. The race between `state` and `input` is reported the same way; retry after a new state.
- `POST /v0/stop` is immediate and does not need a JSON body. It clears keys and pending look/slot/close requests; `seq`/`lease_ms` remain as historical values. It does not disconnect the player.

## Error responses

```json
{ "ok": false, "error": { "code": "invalid_lease", "message": "lease_ms must be between 50 and 1000" } }
```

| HTTP | Typical codes |
| --- | --- |
| 400 | `invalid_json`, `invalid_request`, `missing_field`, `invalid_field`, `invalid_seq`, `invalid_lease`, `invalid_keys`, `unknown_field`, `invalid_look`, `invalid_slot` |
| 401 | `unauthorized` |
| 404 | `not_found` |
| 405 | `method_not_allowed` |
| 409 | `not_in_world` |
| 413 | `payload_too_large` |
| 415 | `unsupported_media_type` |
| 500 | `state_failed`, `internal_error` |
| 503/504 | `interrupted`, `state_timeout` |

Validation is strict: unknown keys in the root, `keys`, or `look` objects are rejected; booleans must be JSON booleans; numbers must be finite; `seq`, `lease_ms`, and `select_slot` must be integers. `pitch` outside −90..90 is clamped rather than rejected. Yaw is wrapped to the −180..180 range.

## Versioning and compatibility

The `/v0/` prefix and numeric `protocol` field are the compatibility boundary. Additive JSON fields are allowed within v0; clients should ignore fields they do not know. Removing or changing the meaning of a field requires a new protocol version. v0.2.0 adds `attack`, `use`, `select_slot`, `close_screen`, `screen_open`, `screen_type`, `hotbar`, `off_hand`, `attack_strength`, `using_item`, and `breaking`; an older client that sends only the seven movement keys still works (missing `attack`/`use` mean false). v0.3.0 adds no BodyLink fields; it changes the default sense box to `sense_radius=5`, `sense_vertical=4` and adds `ParkourFollower` and seeded courses. v0.4.0 adds `width`, `height`, `eye_height`, `hostile`, and `velocity` to each `senses.entities` entry and adds `CombatFollower` in the SDK. v0.5.0 adds optional creeper-only `swelling` and `ignited` entity fields and a `sense_fov` config cone (30–360°, default 360 = off). v0.6.0 adds optional `blocking` and `using_item` fields for living entities. v0.6.1 adds no wire fields; it adds optional SDK golden-apple healing using the existing `hotbar` observation. v0.7.0 adds no wire fields; it adds PvP stages, bow aiming and advanced item loadouts in the SDK/benchmarks. v0.8.0 adds no wire fields; it adds passive target types, bow lead tuning, a larger observation-radius bound and the Ender Dragon benchmark. The current Java mod targets Minecraft 26.4.1 specifically; the wire protocol is independent of the Minecraft version.

## Transport examples

```sh
TOKEN=$(cat ~/.minecraft/config/playerbody.token)
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8734/v0/state

# walk/sprint for a short lease
curl -X POST http://127.0.0.1:8734/v0/input \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"seq":1,"lease_ms":250,"keys":{"forward":true,"sprint":true},"look":{"yaw":0,"pitch":0}}'

# select slot 0, then use it while looking slightly down
curl -X POST http://127.0.0.1:8734/v0/input \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"seq":2,"lease_ms":150,"select_slot":0,"keys":{"use":true},"look":{"yaw":0,"pitch":30}}'

# close a container screen
curl -X POST http://127.0.0.1:8734/v0/input \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"seq":3,"lease_ms":250,"close_screen":true}'

curl -X POST -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8734/v0/stop
```

See [sdk/src/types.ts](../sdk/src/types.ts) for the TypeScript view of the same shapes and [sdk/README.md](../sdk/README.md) for interaction examples.
