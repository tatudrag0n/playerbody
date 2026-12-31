import { DEFAULT_ALIGNMENT_TOLERANCE_DEG, WaypointFollower, shortestYawDelta, yawToTarget } from './follower.ts';
import type { FollowerInput, WaypointFollowerOptions } from './follower.ts';
import type { WorldState } from './types.ts';

export type GapAction = 'none' | 'jump' | 'unsafe';

/** Result of the local look-ahead support scan along the current target direction. */
export interface GapAnalysis {
  action: GapAction;
  edgeDistance: number | null;
  landingDistance: number | null;
  gapWidth: number | null;
}

export interface ParkourFollowerOptions extends WaypointFollowerOptions {
  /** How far ahead (blocks) to look for the first missing support. Default 1.2. */
  lookAhead?: number;
  /** Jump once the first missing support is within this distance. Default 0.5. */
  jumpTriggerDistance?: number;
  /** Maximum distance to scan for a landing block. Default 4.5. */
  landingSearch?: number;
  /** Maximum gap width (blocks along the path) the controller will attempt. Default 3.0. */
  maxGapJump?: number;
  /** Minimum horizontal speed before attempting a gap jump. Default 3.5 blocks/s. */
  minJumpSpeed?: number;
  /** Support scan step in blocks. Default 0.05. */
  probeStep?: number;
  /** Optional expected feet Y at the target; arrival also requires being on ground there. */
  targetY?: number;
}

const DEFAULTS = {
  lookAhead: 1.2,
  jumpTriggerDistance: 0.5,
  landingSearch: 4.5,
  maxGapJump: 3.0,
  minJumpSpeed: 3.5,
  probeStep: 0.05,
} as const;

/**
 * A WaypointFollower with a local parkour reflex: if the visible support in front
 * disappears, it sprint-jumps when a landing block is visible within range, or
 * brakes before the edge when the gap cannot be crossed. It only uses the
 * player-centric `senses.blocks` observation; no hidden terrain is consulted.
 */
export class ParkourFollower {
  readonly #base: WaypointFollower;
  readonly #lookAhead: number;
  readonly #jumpTriggerDistance: number;
  readonly #landingSearch: number;
  readonly #maxGapJump: number;
  readonly #minJumpSpeed: number;
  readonly #probeStep: number;
  readonly #targetY: number | undefined;
  readonly #alignmentToleranceDeg: number;
  readonly #sprint: boolean;

  constructor(options: ParkourFollowerOptions) {
    this.#base = new WaypointFollower(options);
    this.#lookAhead = positive('lookAhead', options.lookAhead ?? DEFAULTS.lookAhead);
    this.#jumpTriggerDistance = nonNegative(
      'jumpTriggerDistance', options.jumpTriggerDistance ?? DEFAULTS.jumpTriggerDistance);
    this.#landingSearch = positive('landingSearch', options.landingSearch ?? DEFAULTS.landingSearch);
    this.#maxGapJump = positive('maxGapJump', options.maxGapJump ?? DEFAULTS.maxGapJump);
    this.#minJumpSpeed = nonNegative('minJumpSpeed', options.minJumpSpeed ?? DEFAULTS.minJumpSpeed);
    this.#probeStep = positive('probeStep', options.probeStep ?? DEFAULTS.probeStep);
    if (options.targetY !== undefined && !Number.isFinite(options.targetY)) {
      throw new RangeError('targetY must be a finite number');
    }
    this.#targetY = options.targetY;
    this.#alignmentToleranceDeg = options.alignmentToleranceDeg ?? DEFAULT_ALIGNMENT_TOLERANCE_DEG;
    this.#sprint = options.sprint ?? true;
    if (this.#jumpTriggerDistance > this.#lookAhead) {
      throw new RangeError('jumpTriggerDistance must not exceed lookAhead');
    }
    if (this.#landingSearch <= this.#lookAhead) {
      throw new RangeError('landingSearch must be greater than lookAhead');
    }
  }

  get seq(): number {
    return this.#base.seq;
  }

  get stopRadius(): number {
    return this.#base.stopRadius;
  }

  get target(): { x: number; z: number } {
    return this.#base.target;
  }

  distanceToTarget(state: WorldState): number | null {
    return this.#base.distanceToTarget(state);
  }

  isAtTarget(state: WorldState): boolean {
    if (!this.#base.isAtTarget(state)) return false;
    const player = state.player;
    if (player === undefined || !player.on_ground) return false;
    return this.#targetY === undefined || Math.abs(player.position.y - this.#targetY) <= 0.35;
  }

  #isAligned(state: WorldState, commandedYaw: number): boolean {
    const player = state.player;
    if (player === undefined) return false;
    const dx = this.#base.target.x - player.position.x;
    const dz = this.#base.target.z - player.position.z;
    if (Math.hypot(dx, dz) <= 1e-9) return false;
    const targetYaw = yawToTarget(dx, dz);
    return Math.abs(shortestYawDelta(targetYaw - commandedYaw)) <= this.#alignmentToleranceDeg + 1e-9;
  }

  /**
   * Scan for a missing-support run in the direction of the target. The returned
   * distances are along that horizontal direction from the player's position.
   */
  analyzeGap(state: WorldState): GapAnalysis {
    const none: GapAnalysis = { action: 'none', edgeDistance: null, landingDistance: null, gapWidth: null };
    const player = state.player;
    const blocks = state.senses?.blocks;
    if (player === undefined || !player.on_ground || blocks === undefined || blocks.length === 0) {
      return none;
    }

    const target = this.#base.target;
    const dx = target.x - player.position.x;
    const dz = target.z - player.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-9) return none;
    const ux = dx / distance;
    const uz = dz / distance;

    const solid = new Set<string>();
    for (const block of blocks) {
      if (block.solid) solid.add(`${block.x},${block.y},${block.z}`);
    }
    const feetBlockY = Math.floor(player.position.y - 0.05);
    const hasSupport = (d: number): boolean => {
      const x = player.position.x + ux * d;
      const z = player.position.z + uz * d;
      return solid.has(`${Math.floor(x)},${feetBlockY},${Math.floor(z)}`);
    };

    const sampleAt = (index: number): number => Math.round(index * this.#probeStep * 1_000_000) / 1_000_000;

    let edgeDistance: number | null = null;
    for (let index = 1; ; index += 1) {
      const d = sampleAt(index);
      if (d > this.#lookAhead + 1e-9) break;
      if (!hasSupport(d)) {
        edgeDistance = d;
        break;
      }
    }
    if (edgeDistance === null) return none;

    let landingDistance: number | null = null;
    for (let index = Math.round(edgeDistance / this.#probeStep) + 1; ; index += 1) {
      const d = sampleAt(index);
      if (d > this.#landingSearch + 1e-9) break;
      if (hasSupport(d)) {
        landingDistance = d;
        break;
      }
    }
    if (landingDistance === null) {
      return { action: 'unsafe', edgeDistance, landingDistance: null, gapWidth: null };
    }

    const gapWidth = landingDistance - edgeDistance;
    const speed = Math.hypot(player.velocity.x, player.velocity.z);
    // The probe grid can overshoot a diagonal block gap by a couple of steps.
    // Allow that measurement error rather than braking at a real 3-block gap.
    const gapTolerance = this.#probeStep * 2;
    if (gapWidth > this.#maxGapJump + gapTolerance + 1e-9 || speed < this.#minJumpSpeed - 1e-9) {
      return { action: 'unsafe', edgeDistance, landingDistance, gapWidth };
    }
    if (edgeDistance <= this.#jumpTriggerDistance + 1e-9) {
      return { action: 'jump', edgeDistance, landingDistance, gapWidth };
    }
    return { action: 'none', edgeDistance, landingDistance, gapWidth };
  }

  /**
   * Produce the next command. The base follower handles steering, alignment and
   * braking; this layer can add a gap jump or override a forward command with
   * braking when the visible gap cannot be crossed.
   */
  next(state: WorldState): FollowerInput | null {
    const command = this.#base.next(state);
    if (command === null || state.player === undefined) {
      return command;
    }
    if (!state.player.on_ground) {
      // The base follower goes neutral when the horizontal target is inside its
      // stop radius. Midair, that would kill momentum and make us land short.
      // Keep moving toward the target while aligned until we actually touch down.
      if (this.#base.isAtTarget(state) && !this.isAtTarget(state)) {
        const dx = this.#base.target.x - state.player.position.x;
        const dz = this.#base.target.z - state.player.position.z;
        if (this.#isAligned(state, command.look.yaw)) {
          command.keys.forward = true;
          command.keys.sprint = this.#sprint;
        }
      }
      return command;
    }
    const gap = this.analyzeGap(state);
    if (gap.action === 'jump') {
      // The base follower may be braking for the target just as the jump edge
      // arrives. A jump takes precedence over that brake when we are aligned.
      if (this.#isAligned(state, command.look.yaw)) {
        command.keys.forward = true;
        command.keys.sprint = this.#sprint;
        command.keys.back = false;
        command.keys.jump = true;
      }
    } else if (gap.action === 'unsafe' && command.keys.forward) {
      command.keys.forward = false;
      command.keys.sprint = false;
      command.keys.back = true;
      command.keys.jump = false;
    }
    return command;
  }
}

function positive(name: string, value: number): number {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a finite positive number`);
  return value;
}

function nonNegative(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be a finite number >= 0`);
  return value;
}
