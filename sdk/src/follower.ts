import type { InputKeys, InputRequest, Look, WorldState } from './types.ts';

export const DEFAULT_STOP_RADIUS = 0.5;
export const DEFAULT_TURN_RATE_DEG_PER_SEC = 120;
export const DEFAULT_ALIGNMENT_TOLERANCE_DEG = 10;
export const DEFAULT_BRAKE_DECELERATION = 6;
export const DEFAULT_LEASE_MS = 250;
export const DEFAULT_INITIAL_DT_MS = 50;
export const DEFAULT_MAX_DT_MS = 1000;

export interface WaypointFollowerOptions {
  /** Target world X coordinate. */
  x: number;
  /** Target world Z coordinate. */
  z: number;
  /** Arrival radius in blocks. Defaults to 0.5. */
  stopRadius?: number;
  /** Maximum yaw change in degrees per second. Defaults to 120. */
  turnRateDegPerSec?: number;
  /** Yaw error at or below which forward movement starts. Defaults to 10 degrees. */
  alignmentToleranceDeg?: number;
  /** Assumed braking deceleration in blocks per second squared. Defaults to 6. */
  brakeDeceleration?: number;
  /** Input lease sent on every command. Must be in 50..1000 ms. Defaults to 250. */
  leaseMs?: number;
  /** Whether to hold sprint while moving forward. Defaults to true. */
  sprint?: boolean;
  /** Sequence number before the first command. Defaults to 0, so the first seq is 1. */
  initialSeq?: number;
  /** Time used for the first bounded turn, in milliseconds. Defaults to 50. */
  initialDtMs?: number;
  /** Upper bound applied to elapsed state time, in milliseconds. Defaults to 1000. */
  maxDtMs?: number;
}

export type FollowerInput = InputRequest & {
  seq: number;
  lease_ms: number;
  keys: Required<InputKeys>;
  look: Look;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Wrap a yaw in degrees to the half-open interval [-180, 180). */
export function normalizeYaw(yaw: number): number {
  const wrapped = ((((yaw + 180) % 360) + 360) % 360) - 180;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

/** Shortest signed rotation in degrees from 0 to a yaw delta, in [-180, 180). */
export function shortestYawDelta(deltaDeg: number): number {
  return normalizeYaw(deltaDeg);
}

/**
 * Minecraft yaw needed to face the horizontal direction (dx, dz).
 * Yaw 0 faces +Z, yaw 90 faces -X, yaw -90 faces +X.
 */
export function yawToTarget(dx: number, dz: number): number {
  return normalizeYaw((Math.atan2(-dx, dz) * 180) / Math.PI);
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number`);
}

function assertAtLeast(name: string, value: number, minimum: number): void {
  assertFinite(name, value);
  if (value < minimum) throw new RangeError(`${name} must be at least ${minimum}`);
}

export class WaypointFollower {
  #x: number;
  #z: number;
  #stopRadius: number;
  #turnRateDegPerSec: number;
  #alignmentToleranceDeg: number;
  #brakeDeceleration: number;
  #leaseMs: number;
  #sprint: boolean;
  #initialDtMs: number;
  #maxDtMs: number;
  #lastNowMs: number | undefined;
  #seq: number;

  constructor(options: WaypointFollowerOptions) {
    assertFinite('x', options.x);
    assertFinite('z', options.z);

    const stopRadius = options.stopRadius ?? DEFAULT_STOP_RADIUS;
    const turnRate = options.turnRateDegPerSec ?? DEFAULT_TURN_RATE_DEG_PER_SEC;
    const tolerance = options.alignmentToleranceDeg ?? DEFAULT_ALIGNMENT_TOLERANCE_DEG;
    const brakeDeceleration = options.brakeDeceleration ?? DEFAULT_BRAKE_DECELERATION;
    const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
    const initialSeq = options.initialSeq ?? 0;
    const initialDtMs = options.initialDtMs ?? DEFAULT_INITIAL_DT_MS;
    const maxDtMs = options.maxDtMs ?? DEFAULT_MAX_DT_MS;

    assertAtLeast('stopRadius', stopRadius, 0);
    assertAtLeast('turnRateDegPerSec', turnRate, 0);
    assertAtLeast('alignmentToleranceDeg', tolerance, 0);
    if (tolerance > 180) throw new RangeError('alignmentToleranceDeg must be at most 180');
    assertFinite('brakeDeceleration', brakeDeceleration);
    if (brakeDeceleration <= 0) throw new RangeError('brakeDeceleration must be greater than 0');
    assertFinite('leaseMs', leaseMs);
    if (!Number.isInteger(leaseMs) || leaseMs < 50 || leaseMs > 1000) {
      throw new RangeError('leaseMs must be an integer between 50 and 1000');
    }
    if (!Number.isSafeInteger(initialSeq) || initialSeq < 0) {
      throw new RangeError('initialSeq must be a non-negative safe integer');
    }
    assertAtLeast('initialDtMs', initialDtMs, 0);
    assertAtLeast('maxDtMs', maxDtMs, 0);

    this.#x = options.x;
    this.#z = options.z;
    this.#stopRadius = stopRadius;
    this.#turnRateDegPerSec = turnRate;
    this.#alignmentToleranceDeg = tolerance;
    this.#brakeDeceleration = brakeDeceleration;
    this.#leaseMs = leaseMs;
    this.#sprint = options.sprint ?? true;
    this.#initialDtMs = initialDtMs;
    this.#maxDtMs = maxDtMs;
    this.#seq = initialSeq;
  }

  get seq(): number {
    return this.#seq;
  }

  get stopRadius(): number {
    return this.#stopRadius;
  }

  get target(): { x: number; z: number } {
    return { x: this.#x, z: this.#z };
  }

  /** Horizontal distance to the target, or null when there is no connected player. */
  distanceToTarget(state: WorldState): number | null {
    if (!state.connected || !state.player) return null;
    return Math.hypot(this.#x - state.player.position.x, this.#z - state.player.position.z);
  }

  /** True when a connected player is horizontally within stopRadius of the target. */
  isAtTarget(state: WorldState): boolean {
    const distance = this.distanceToTarget(state);
    return distance !== null && distance <= this.#stopRadius;
  }

  /**
   * Produce the next input command from a state observation.
   *
   * Returns null when disconnected or when no player is present. A connected
   * player at the target gets a command with every movement key false. Each
   * non-null call consumes exactly one monotonically increasing seq.
   */
  next(state: WorldState): FollowerInput | null {
    if (!state.connected || !state.player) return null;

    const player = state.player;
    const dx = this.#x - player.position.x;
    const dz = this.#z - player.position.z;
    const distance = Math.hypot(dx, dz);
    const dtMs = this.#advanceClock(state.now_ms);

    const targetYaw = yawToTarget(dx, dz);
    const yawError = shortestYawDelta(targetYaw - player.yaw);
    const maxTurn = (this.#turnRateDegPerSec * dtMs) / 1000;
    const yaw = normalizeYaw(player.yaw + clamp(yawError, -maxTurn, maxTurn));
    const aligned = Math.abs(shortestYawDelta(targetYaw - yaw)) <= this.#alignmentToleranceDeg + 1e-9;

    const seq = ++this.#seq;
    const keys: Required<InputKeys> = {
      forward: false,
      back: false,
      left: false,
      right: false,
      jump: false,
      sneak: false,
      sprint: false,
      attack: false,
      use: false,
    };

    if (distance > this.#stopRadius) {
      const ux = dx / distance;
      const uz = dz / distance;
      const towardSpeed = Math.max(0, player.velocity.x * ux + player.velocity.z * uz);
      const dtSeconds = dtMs / 1000;
      const stoppingDistance =
        towardSpeed * dtSeconds +
        (towardSpeed * towardSpeed) / (2 * this.#brakeDeceleration);
      const remaining = distance - this.#stopRadius;
      // A player cannot brake with the backward key while airborne; pressing
      // back in midair just kills forward momentum and makes jumps land short.
      const mustBrake = player.on_ground && remaining <= stoppingDistance;

      if (aligned && !mustBrake) {
        keys.forward = true;
        keys.sprint = this.#sprint;
      } else if (aligned && mustBrake && towardSpeed > 0) {
        // Face the target and push backward: brake instead of coasting through the radius.
        keys.back = true;
      }
      keys.jump = player.on_ground && player.horizontal_collision;
    }

    return {
      seq,
      lease_ms: this.#leaseMs,
      keys,
      look: { yaw, pitch: player.pitch },
    };
  }

  #advanceClock(nowMs: number): number {
    let dtMs: number;
    if (this.#lastNowMs === undefined) {
      dtMs = this.#initialDtMs;
    } else if (Number.isFinite(nowMs)) {
      dtMs = Math.max(0, nowMs - this.#lastNowMs);
    } else {
      dtMs = 0;
    }

    if (Number.isFinite(nowMs)) {
      // A server clock reset (now_ms moving backwards) gets one zero-dt tick and
      // then resumes normal per-second budgets from the new timestamp.
      this.#lastNowMs = nowMs;
    }
    return Math.min(dtMs, this.#maxDtMs);
  }
}
