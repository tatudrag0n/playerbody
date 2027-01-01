import {
  DEFAULT_INITIAL_DT_MS,
  DEFAULT_LEASE_MS,
  DEFAULT_MAX_DT_MS,
  normalizeYaw,
  shortestYawDelta,
  yawToTarget,
} from './follower.ts';
import type { FollowerInput } from './follower.ts';
import type { InputKeys, SenseEntity, WorldState } from './types.ts';

/** Common hostile entity types used when an older observation lacks `hostile`. */
const HOSTILE_TYPES = new Set([
  'minecraft:zombie', 'minecraft:husk', 'minecraft:drowned', 'minecraft:zombie_villager',
  'minecraft:skeleton', 'minecraft:stray', 'minecraft:bogged', 'minecraft:wither_skeleton',
  'minecraft:spider', 'minecraft:cave_spider', 'minecraft:creeper', 'minecraft:enderman',
  'minecraft:witch', 'minecraft:vindicator', 'minecraft:pillager', 'minecraft:ravager',
  'minecraft:silverfish', 'minecraft:endermite', 'minecraft:phantom', 'minecraft:blaze',
  'minecraft:magma_cube', 'minecraft:slime', 'minecraft:guardian', 'minecraft:elder_guardian',
  'minecraft:pillager', 'minecraft:evoker', 'minecraft:vex', 'minecraft:warden',
  'minecraft:piglin', 'minecraft:piglin_brute', 'minecraft:zoglin', 'minecraft:ghast',
]);

export interface CombatFollowerOptions {
  /** Restrict targets to these entity type ids. Default: all hostile entities. */
  targetTypes?: readonly string[];
  /** Non-hostile entity types that are still valid targets (e.g. minecraft:end_crystal). */
  targetPassiveTypes?: readonly string[];
  /** Include other players as targets (PvP). Default false. */
  targetPlayers?: boolean;
  /** Prefer a target of this type when several hostiles are visible. */
  targetPriority?: readonly string[];
  /** Ignore hostiles farther than this many blocks. Default 24. */
  maxTargetDistance?: number;
  /** Center-to-player distance at which a melee attack is attempted. Default 3.0. */
  attackRange?: number;
  /** Stop pressing forward inside this horizontal distance. Default 2.4. */
  approachDistance?: number;
  /** Start sprinting while approaching when farther than this. Default 4.5. */
  sprintDistance?: number;
  /** Step backward when a target is closer than this. Default 1.25. */
  retreatDistance?: number;
  /** Maximum yaw and pitch turn in degrees per second. Default 1080. */
  turnRateDegPerSec?: number;
  /** Yaw error at or below which an attack may be started. Default 8. */
  alignmentToleranceDeg?: number;
  /** Pitch error at or below which an attack may be started. Default 10. */
  pitchToleranceDeg?: number;
  /** Input lease sent on every command. Default 250. */
  leaseMs?: number;
  /** Sequence number before the first command. Default 0. */
  initialSeq?: number;
  /** Time used for the first bounded turn. Default 50. */
  initialDtMs?: number;
  /** Upper bound for elapsed state time. Default 1000. */
  maxDtMs?: number;
  /** Minimum observed attack_strength before a new click is sent. Default 0.95. */
  attackCooldownThreshold?: number;
  /** Add a left/right strafe while in melee range. Default false. */
  strafe?: boolean;
  /** How long to hold each strafe direction. Default 600. */
  strafeIntervalMs?: number;
  /** Jump before attacking so melee hits are critical while falling. Default false. */
  criticalHits?: boolean;
  /** Hold use to raise an off-hand shield while closing distance. Default false. */
  shield?: boolean;
  /** Keep the off-hand shield raised between attack clicks. Default false. */
  shieldBetweenAttacks?: boolean;
  /** Do not click while the target is blocking (useful for sword-only duels). Default false. */
  avoidBlockedAttacks?: boolean;
  /** Hotbar slot of a bow. When set, shoot at targets farther than bowMinDistance. */
  bowSlot?: number;
  /** Target distance below which the controller uses the melee weapon slot. Default 6. */
  bowMinDistance?: number;
  /** Hold use this long to fully draw the bow. Default 1000 ms. */
  bowDrawMs?: number;
  /** Cooldown after releasing an arrow. Default 500 ms. */
  bowCooldownMs?: number;
  /** Arrow speed in blocks per tick for lead and gravity aiming. Default 3. */
  bowArrowSpeed?: number;
  /** Arrow gravity in blocks per tick squared. Default 0.05. */
  bowGravity?: number;
  /** Scale the target velocity used for bow lead. Default 1. */
  bowLeadFactor?: number;
  /** Hotbar slot of the primary weapon for dynamic shield-breaker switching. */
  weaponSlot?: number;
  /** Hotbar slot of an axe to use while the target is blocking. */
  shieldBreakerSlot?: number;
  /** Retreat from a swelling creeper before its fuse completes. Default true. */
  creeperEvasion?: boolean;
  /** Creeper swelling value at which to start retreating. Default 0.25. */
  creeperRetreatSwelling?: number;
  /** Horizontal distance to reach before approaching a creeper again. Default 6.5. */
  creeperSafeDistance?: number;
  /** Start eating a healing item when health is at or below this value. 0 disables. Default 0. */
  healBelow?: number;
  /** Hotbar slot containing the healing item; omit to find healItem automatically. */
  healSlot?: number;
  /** Item id used for healing. Default minecraft:golden_apple. */
  healItem?: string;
  /** How long to hold use for a healing item. Default 1800 ms. */
  healDurationMs?: number;
  /** Back away while healing. Default true. */
  healRetreat?: boolean;
}

const DEFAULTS = {
  maxTargetDistance: 24,
  attackRange: 3.0,
  approachDistance: 2.4,
  sprintDistance: 4.5,
  retreatDistance: 1.25,
  turnRateDegPerSec: 1080,
  alignmentToleranceDeg: 8,
  pitchToleranceDeg: 10,
  attackCooldownThreshold: 0.95,
  strafe: false,
  strafeIntervalMs: 600,
  criticalHits: false,
  shield: false,
  shieldBetweenAttacks: false,
  creeperEvasion: true,
  creeperRetreatSwelling: 0.25,
  creeperSafeDistance: 6.5,
  bowMinDistance: 6,
  bowDrawMs: 1000,
  bowCooldownMs: 500,
  bowArrowSpeed: 3,
  bowGravity: 0.05,
  healBelow: 0,
  healItem: 'minecraft:golden_apple',
  healDurationMs: 1800,
  healRetreat: true,
} as const;

function finite(name: string, value: number): number {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number`);
  return value;
}

function nonNegative(name: string, value: number): number {
  finite(name, value);
  if (value < 0) throw new RangeError(`${name} must be >= 0`);
  return value;
}

function positive(name: string, value: number): number {
  finite(name, value);
  if (value <= 0) throw new RangeError(`${name} must be > 0`);
  return value;
}

/**
 * A pure melee combat policy driven only by the player-centric observation.
 * It selects one visible hostile, turns toward its hitbox, closes to melee range,
 * and clicks attack only when the crosshair hit result is on that entity and the
 * vanilla cooldown is ready. It never uses hidden entity data: hostility, hitbox
 * dimensions, observed velocity and creeper swelling are client-visible fields of
 * the same senses.entities list.
 */
export class CombatFollower {
  readonly #targetTypes: ReadonlySet<string> | undefined;
  readonly #targetPassiveTypes: ReadonlySet<string> | undefined;
  readonly #targetPlayers: boolean;
  readonly #targetPriority: readonly string[];
  readonly #maxTargetDistance: number;
  readonly #attackRange: number;
  readonly #approachDistance: number;
  readonly #sprintDistance: number;
  readonly #retreatDistance: number;
  readonly #turnRateDegPerSec: number;
  readonly #alignmentToleranceDeg: number;
  readonly #pitchToleranceDeg: number;
  readonly #attackCooldownThreshold: number;
  readonly #leaseMs: number;
  readonly #initialDtMs: number;
  readonly #maxDtMs: number;
  readonly #strafe: boolean;
  readonly #strafeIntervalMs: number;
  readonly #criticalHits: boolean;
  readonly #shield: boolean;
  readonly #shieldBetweenAttacks: boolean;
  readonly #avoidBlockedAttacks: boolean;
  readonly #bowSlot: number | undefined;
  readonly #bowMinDistance: number;
  readonly #bowDrawMs: number;
  readonly #bowCooldownMs: number;
  readonly #bowArrowSpeed: number;
  readonly #bowGravity: number;
  readonly #bowLeadFactor: number;
  readonly #weaponSlot: number | undefined;
  readonly #shieldBreakerSlot: number | undefined;
  readonly #creeperEvasion: boolean;
  readonly #creeperRetreatSwelling: number;
  readonly #creeperSafeDistance: number;
  readonly #healBelow: number;
  readonly #healSlot: number | undefined;
  readonly #healItem: string;
  readonly #healDurationMs: number;
  readonly #healRetreat: boolean;
  #seq: number;
  #lastNowMs: number | undefined;
  #targetId: string | number | null = null;
  #attackHeld = false;
  #retreatingFromCreeper = false;
  #strafeFlip = false;
  #shieldLowered = false;
  #bowDrawingStart: number | undefined;
  #bowReadyAt = 0;
  #healingUntil: number | undefined;
  #healReturnSlot: number | undefined;

  constructor(options: CombatFollowerOptions = {}) {
    this.#targetTypes = options.targetTypes === undefined ? undefined : new Set(options.targetTypes);
    this.#targetPassiveTypes = options.targetPassiveTypes === undefined ? undefined : new Set(options.targetPassiveTypes);
    this.#targetPlayers = options.targetPlayers ?? false;
    this.#targetPriority = options.targetPriority ?? [];
    this.#maxTargetDistance = positive('maxTargetDistance', options.maxTargetDistance ?? DEFAULTS.maxTargetDistance);
    this.#attackRange = positive('attackRange', options.attackRange ?? DEFAULTS.attackRange);
    this.#approachDistance = nonNegative('approachDistance', options.approachDistance ?? DEFAULTS.approachDistance);
    this.#sprintDistance = nonNegative('sprintDistance', options.sprintDistance ?? DEFAULTS.sprintDistance);
    this.#retreatDistance = nonNegative('retreatDistance', options.retreatDistance ?? DEFAULTS.retreatDistance);
    this.#turnRateDegPerSec = nonNegative('turnRateDegPerSec', options.turnRateDegPerSec ?? DEFAULTS.turnRateDegPerSec);
    const tolerance = options.alignmentToleranceDeg ?? DEFAULTS.alignmentToleranceDeg;
    if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 180) {
      throw new RangeError('alignmentToleranceDeg must be between 0 and 180');
    }
    this.#alignmentToleranceDeg = tolerance;
    const pitchTolerance = options.pitchToleranceDeg ?? DEFAULTS.pitchToleranceDeg;
    if (!Number.isFinite(pitchTolerance) || pitchTolerance < 0 || pitchTolerance > 90) {
      throw new RangeError('pitchToleranceDeg must be between 0 and 90');
    }
    this.#pitchToleranceDeg = pitchTolerance;
    const cooldownThreshold = options.attackCooldownThreshold ?? DEFAULTS.attackCooldownThreshold;
    if (!Number.isFinite(cooldownThreshold) || cooldownThreshold < 0 || cooldownThreshold > 1) {
      throw new RangeError('attackCooldownThreshold must be between 0 and 1');
    }
    this.#attackCooldownThreshold = cooldownThreshold;
    const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
    if (!Number.isInteger(leaseMs) || leaseMs < 50 || leaseMs > 1000) {
      throw new RangeError('leaseMs must be an integer between 50 and 1000');
    }
    this.#leaseMs = leaseMs;
    const initialSeq = options.initialSeq ?? 0;
    if (!Number.isSafeInteger(initialSeq) || initialSeq < 0) {
      throw new RangeError('initialSeq must be a non-negative safe integer');
    }
    this.#seq = initialSeq;
    this.#initialDtMs = positive('initialDtMs', options.initialDtMs ?? DEFAULT_INITIAL_DT_MS);
    this.#maxDtMs = positive('maxDtMs', options.maxDtMs ?? DEFAULT_MAX_DT_MS);
    this.#strafe = options.strafe ?? DEFAULTS.strafe;
    this.#strafeIntervalMs = positive('strafeIntervalMs', options.strafeIntervalMs ?? DEFAULTS.strafeIntervalMs);
    this.#criticalHits = options.criticalHits ?? DEFAULTS.criticalHits;
    this.#shield = options.shield ?? DEFAULTS.shield;
    this.#shieldBetweenAttacks = options.shieldBetweenAttacks ?? DEFAULTS.shieldBetweenAttacks;
    this.#avoidBlockedAttacks = options.avoidBlockedAttacks ?? false;
    if (options.bowSlot !== undefined && (!Number.isInteger(options.bowSlot) || options.bowSlot < 0 || options.bowSlot > 8)) {
      throw new RangeError('bowSlot must be an integer between 0 and 8');
    }
    this.#bowSlot = options.bowSlot;
    this.#bowMinDistance = nonNegative('bowMinDistance', options.bowMinDistance ?? DEFAULTS.bowMinDistance);
    this.#bowDrawMs = positive('bowDrawMs', options.bowDrawMs ?? DEFAULTS.bowDrawMs);
    this.#bowCooldownMs = nonNegative('bowCooldownMs', options.bowCooldownMs ?? DEFAULTS.bowCooldownMs);
    this.#bowArrowSpeed = positive('bowArrowSpeed', options.bowArrowSpeed ?? DEFAULTS.bowArrowSpeed);
    this.#bowGravity = nonNegative('bowGravity', options.bowGravity ?? DEFAULTS.bowGravity);
    this.#bowLeadFactor = nonNegative('bowLeadFactor', options.bowLeadFactor ?? 1);
    if (options.weaponSlot !== undefined && (!Number.isInteger(options.weaponSlot) || options.weaponSlot < 0 || options.weaponSlot > 8)) {
      throw new RangeError('weaponSlot must be an integer between 0 and 8');
    }
    if (options.shieldBreakerSlot !== undefined && (!Number.isInteger(options.shieldBreakerSlot) || options.shieldBreakerSlot < 0 || options.shieldBreakerSlot > 8)) {
      throw new RangeError('shieldBreakerSlot must be an integer between 0 and 8');
    }
    this.#weaponSlot = options.weaponSlot;
    this.#shieldBreakerSlot = options.shieldBreakerSlot;
    this.#creeperEvasion = options.creeperEvasion ?? DEFAULTS.creeperEvasion;
    const creeperSwelling = options.creeperRetreatSwelling ?? DEFAULTS.creeperRetreatSwelling;
    if (!Number.isFinite(creeperSwelling) || creeperSwelling < 0 || creeperSwelling > 1) {
      throw new RangeError('creeperRetreatSwelling must be between 0 and 1');
    }
    this.#creeperRetreatSwelling = creeperSwelling;
    this.#creeperSafeDistance = nonNegative('creeperSafeDistance', options.creeperSafeDistance ?? DEFAULTS.creeperSafeDistance);
    this.#healBelow = nonNegative('healBelow', options.healBelow ?? DEFAULTS.healBelow);
    if (options.healSlot !== undefined && (!Number.isInteger(options.healSlot) || options.healSlot < 0 || options.healSlot > 8)) {
      throw new RangeError('healSlot must be an integer between 0 and 8');
    }
    this.#healSlot = options.healSlot;
    this.#healItem = options.healItem ?? DEFAULTS.healItem;
    this.#healDurationMs = positive('healDurationMs', options.healDurationMs ?? DEFAULTS.healDurationMs);
    this.#healRetreat = options.healRetreat ?? DEFAULTS.healRetreat;
  }

  /** Sequence number of the last command produced. */
  get seq(): number { return this.#seq; }

  /** Currently tracked entity id, or null when no hostile is selected. */
  get targetId(): string | number | null { return this.#targetId; }

  /** Return the currently tracked target from a state, if it is still visible. */
  target(state: WorldState): SenseEntity | null {
    if (state.senses === undefined) return null;
    const id = this.#targetId;
    if (id === null) return null;
    return state.senses.entities.find((entity) => entity.id === id && this.#eligible(entity)) ?? null;
  }

  #bowAim(player: NonNullable<WorldState['player']>, target: SenseEntity): { yaw: number; pitch: number } {
    const eyeX = player.position.x; const eyeY = player.position.y + player.eye_height; const eyeZ = player.position.z;
    const tx = target.x; const ty = target.y + this.#aimHeight(target); const tz = target.z;
    const tvx = (target.velocity?.x ?? 0) / 20 * this.#bowLeadFactor; const tvy = (target.velocity?.y ?? 0) / 20 * this.#bowLeadFactor; const tvz = (target.velocity?.z ?? 0) / 20 * this.#bowLeadFactor;
    let aimX = tx; let aimY = ty; let aimZ = tz; let pitch = 0;
    for (let i = 0; i < 4; i += 1) {
      const dx = aimX - eyeX; const dz = aimZ - eyeZ; const d = Math.hypot(dx, dz);
      const cosPitch = Math.max(0.01, Math.cos(pitch * Math.PI / 180));
      const timeTicks = d / (this.#bowArrowSpeed * cosPitch);
      aimX = tx + tvx * timeTicks; aimY = ty + tvy * timeTicks; aimZ = tz + tvz * timeTicks;
      pitch = -Math.atan2(aimY - eyeY + 0.5 * this.#bowGravity * timeTicks * timeTicks, d) * 180 / Math.PI;
    }
    return { yaw: yawToTarget(aimX - eyeX, aimZ - eyeZ), pitch: Math.max(-90, Math.min(90, pitch)) };
  }

  #bowCommand(state: WorldState, player: NonNullable<WorldState['player']>, target: SenseEntity, keys: Required<InputKeys>): FollowerInput {
    const now = Number.isFinite(state.now_ms) ? state.now_ms : 0;
    const look = this.#bowAim(player, target);
    if (player.selected_slot !== this.#bowSlot) {
      this.#bowDrawingStart = undefined;
      this.#seq += 1;
      return { seq: this.#seq, lease_ms: this.#leaseMs, keys, look, select_slot: this.#bowSlot };
    }
    if (this.#bowDrawingStart === undefined) {
      if (now < this.#bowReadyAt) {
        this.#seq += 1;
        return { seq: this.#seq, lease_ms: this.#leaseMs, keys, look };
      }
      this.#bowDrawingStart = now;
      keys.use = true;
      this.#seq += 1;
      return { seq: this.#seq, lease_ms: this.#leaseMs, keys, look };
    }
    keys.use = true;
    if (now - this.#bowDrawingStart >= this.#bowDrawMs) {
      keys.use = false;
      this.#bowDrawingStart = undefined;
      this.#bowReadyAt = now + this.#bowCooldownMs;
    }
    this.#seq += 1;
    return { seq: this.#seq, lease_ms: this.#leaseMs, keys, look };
  }

  #findHealSlot(player: NonNullable<WorldState['player']>): number | undefined {
    const hotbar = player.hotbar;
    if (hotbar === undefined) return undefined;
    if (this.#healSlot !== undefined) {
      const entry = hotbar.find((slot) => slot.slot === this.#healSlot);
      return entry !== undefined && entry.count > 0 && entry.item === this.#healItem ? this.#healSlot : undefined;
    }
    return hotbar.find((slot) => slot.item === this.#healItem && slot.count > 0)?.slot;
  }

  #eligible(entity: SenseEntity): boolean {
    if (entity.type === 'minecraft:player') {
      if (!this.#targetPlayers) return false;
      return this.#targetTypes === undefined || this.#targetTypes.has('minecraft:player');
    }
    if (this.#targetPassiveTypes?.has(entity.type)) return true;
    if (entity.hostile === false) return false;
    if (this.#targetTypes !== undefined) return this.#targetTypes.has(entity.type);
    if (entity.hostile === true) return true;
    return HOSTILE_TYPES.has(entity.type);
  }

  #selectTarget(state: WorldState, hostiles: SenseEntity[]): SenseEntity | null {
    if (hostiles.length === 0) return null;
    const current = hostiles.find((entity) => entity.id === this.#targetId);
    const inRange = hostiles.filter((entity) => this.#distance(state, entity) <= this.#maxTargetDistance);
    if (inRange.length === 0) return null;
    if (current !== undefined && this.#distance(state, current) <= this.#maxTargetDistance) {
      return current;
    }
    for (const type of this.#targetPriority) {
      const preferred = inRange.filter((entity) => entity.type === type);
      if (preferred.length > 0) {
        preferred.sort((a, b) => this.#distance(state, a) - this.#distance(state, b));
        return preferred[0]!;
      }
    }
    return inRange.reduce((best, entity) =>
      this.#distance(state, entity) < this.#distance(state, best) ? entity : best, inRange[0]!);
  }

  #distance(state: WorldState, entity: SenseEntity): number {
    const player = state.player;
    if (player === undefined) return Infinity;
    const dx = entity.x - player.position.x;
    const dy = (entity.y + this.#aimHeight(entity)) - (player.position.y + player.eye_height);
    const dz = entity.z - player.position.z;
    return Math.hypot(dx, dy, dz);
  }

  #aimHeight(entity: SenseEntity): number {
    return (entity.height ?? 1.8) * 0.55;
  }

  #shouldRetreatFromCreeper(target: SenseEntity, horizontalDistance: number): boolean {
    if (!this.#creeperEvasion) return false;
    const isCreeper = target.type === 'minecraft:creeper' || target.swelling !== undefined;
    if (!isCreeper) {
      this.#retreatingFromCreeper = false;
      return false;
    }
    if (!this.#retreatingFromCreeper && (target.swelling ?? 0) >= this.#creeperRetreatSwelling) {
      this.#retreatingFromCreeper = true;
    }
    if (this.#retreatingFromCreeper) {
      if ((target.swelling ?? 0) <= 0.01 && horizontalDistance >= this.#creeperSafeDistance) {
        this.#retreatingFromCreeper = false;
        return false;
      }
      return true;
    }
    return false;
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
      this.#lastNowMs = nowMs;
    }
    return Math.min(dtMs, this.#maxDtMs);
  }

  /** Produce the next command, or null when no world/player is available. */
  next(state: WorldState): FollowerInput | null {
    const player = state.player;
    if (!state.connected || player === undefined) return null;
    const dtMs = this.#advanceClock(state.now_ms);
    const hostiles = (state.senses?.entities ?? []).filter((entity) => this.#eligible(entity));
    const target = this.#selectTarget(state, hostiles);
    this.#targetId = target?.id ?? null;

    const keys: Required<InputKeys> = {
      forward: false, back: false, left: false, right: false, jump: false,
      sneak: false, sprint: false, attack: false, use: false,
    };
    let look = { yaw: player.yaw, pitch: player.pitch };

    if (this.#healBelow > 0) {
      const now = Number.isFinite(state.now_ms) ? state.now_ms : 0;
      if (this.#healingUntil !== undefined) {
        if (now >= this.#healingUntil) {
          const returnSlot = this.#healReturnSlot;
          this.#healingUntil = undefined;
          this.#healReturnSlot = undefined;
          this.#attackHeld = false;
          this.#shieldLowered = false;
          this.#seq += 1;
          return { seq: this.#seq, lease_ms: this.#leaseMs, keys, look, ...(returnSlot === undefined ? {} : { select_slot: returnSlot }) };
        }
        keys.use = true;
        if (this.#healRetreat) keys.back = true;
        this.#seq += 1;
        return { seq: this.#seq, lease_ms: this.#leaseMs, keys, look };
      }
      if (player.health <= this.#healBelow) {
        const slot = this.#findHealSlot(player);
        if (slot !== undefined) {
          this.#healReturnSlot = player.selected_slot ?? 0;
          if (this.#healReturnSlot === slot) this.#healReturnSlot = 0;
          this.#bowDrawingStart = undefined;
          this.#healingUntil = now + this.#healDurationMs;
          this.#attackHeld = false;
          this.#shieldLowered = false;
          keys.use = true;
          if (this.#healRetreat) keys.back = true;
          this.#seq += 1;
          return { seq: this.#seq, lease_ms: this.#leaseMs, keys, look, select_slot: slot };
        }
      }
    }

    if (target !== null && this.#bowSlot !== undefined) {
      const bdx = target.x - player.position.x; const bdz = target.z - player.position.z; const bdy = target.y + this.#aimHeight(target) - (player.position.y + player.eye_height);
      const bowDistance = Math.hypot(bdx, bdy, bdz);
      if (bowDistance > this.#bowMinDistance) {
        return this.#bowCommand(state, player, target, keys);
      }
      this.#bowDrawingStart = undefined;
    }

    if (target !== null) {
      const creeperDx = target.x - player.position.x;
      const creeperDz = target.z - player.position.z;
      const creeperHorizontal = Math.hypot(creeperDx, creeperDz);
      if (this.#shouldRetreatFromCreeper(target, creeperHorizontal)) {
        const awayYaw = creeperHorizontal > 1e-9 ? yawToTarget(-creeperDx, -creeperDz) : player.yaw;
        const maxTurn = this.#turnRateDegPerSec * (dtMs / 1000);
        const yaw = normalizeYaw(player.yaw + Math.max(-maxTurn, Math.min(maxTurn, shortestYawDelta(awayYaw - player.yaw))));
        look = { yaw, pitch: player.pitch };
        keys.forward = true;
        keys.sprint = true;
        if (player.horizontal_collision) keys.left = true;
        this.#attackHeld = false;
        this.#shieldLowered = false;
      } else {
      const aimY = target.y + this.#aimHeight(target);
      const dx = target.x - player.position.x;
      const dz = target.z - player.position.z;
      const eyeY = player.position.y + player.eye_height;
      const dy = aimY - eyeY;
      const horizontal = Math.hypot(dx, dz);
      const targetYaw = horizontal > 1e-9 ? yawToTarget(dx, dz) : player.yaw;
      const targetPitch = horizontal > 1e-9 ? -Math.atan2(dy, horizontal) * 180 / Math.PI : 0;
      const maxTurn = this.#turnRateDegPerSec * (dtMs / 1000);
      const yaw = normalizeYaw(player.yaw + Math.max(-maxTurn, Math.min(maxTurn, shortestYawDelta(targetYaw - player.yaw))));
      const pitch = Math.max(-90, Math.min(90, player.pitch + Math.max(-maxTurn, Math.min(maxTurn, targetPitch - player.pitch))));
      look = { yaw, pitch };
      const yawAligned = Math.abs(shortestYawDelta(targetYaw - yaw)) <= this.#alignmentToleranceDeg + 1e-9;
      const pitchAligned = Math.abs(targetPitch - pitch) <= this.#pitchToleranceDeg + 1e-9;
      const distance = Math.hypot(dx, dy, dz);

      if (yawAligned) {
        if (distance > this.#approachDistance) {
          keys.forward = true;
          keys.sprint = distance > this.#sprintDistance;
        } else if (distance < this.#retreatDistance) {
          keys.back = true;
        }
      }

      if (this.#shield && distance > this.#attackRange) keys.use = true;

      if (this.#strafe && distance <= this.#attackRange && (keys.forward || (!keys.back))) {
        if (player.horizontal_collision) this.#strafeFlip = !this.#strafeFlip;
        const phase = (Math.floor(state.now_ms / this.#strafeIntervalMs) + (this.#strafeFlip ? 1 : 0)) % 2;
        if (phase === 0) keys.left = true; else keys.right = true;
      }

      const looking = state.senses?.looking_at as
        | { kind?: string; id?: string | number }
        | null
        | undefined;
      const crosshairOnTarget = looking?.kind === 'entity' && looking.id === target.id;
      const strength = player.attack_strength ?? 1;
      if (this.#criticalHits && player.on_ground && crosshairOnTarget && distance <= this.#attackRange && yawAligned && pitchAligned && strength >= this.#attackCooldownThreshold) {
        keys.jump = true;
      }
      const criticalReady = !this.#criticalHits || (!player.on_ground && player.velocity.y < 0);
      const canAttack = crosshairOnTarget && distance <= this.#attackRange && yawAligned && pitchAligned && criticalReady && !(this.#avoidBlockedAttacks && target.blocking === true);
      const shieldMode = this.#shield && this.#shieldBetweenAttacks;
      if (shieldMode) {
        const readyToClick = canAttack && !this.#attackHeld && strength >= this.#attackCooldownThreshold;
        if (this.#attackHeld) {
          keys.attack = false;
          this.#attackHeld = false;
          this.#shieldLowered = false;
          keys.use = true;
        } else if (readyToClick) {
          if (!this.#shieldLowered) {
            // Lower the shield for one full tick before clicking: vanilla ignores
            // entity attacks while a shield is still being used.
            keys.attack = false;
            keys.use = false;
            this.#shieldLowered = true;
          } else {
            keys.attack = true;
            keys.use = false;
            this.#attackHeld = true;
            this.#shieldLowered = false;
          }
        } else {
          keys.attack = false;
          keys.use = true;
          this.#shieldLowered = false;
        }
      } else if (canAttack && !this.#attackHeld && strength >= this.#attackCooldownThreshold) {
        keys.attack = true;
        this.#attackHeld = true;
      } else {
        keys.attack = false;
        this.#attackHeld = false;
      }
      }
    }

    let selectSlot: number | undefined;
    if (target !== null) {
      let desired: number | undefined;
      if (this.#bowSlot !== undefined) {
        const bdx = target.x - player.position.x; const bdz = target.z - player.position.z; const bdy = target.y + this.#aimHeight(target) - (player.position.y + player.eye_height);
        const bowDistance = Math.hypot(bdx, bdy, bdz);
        desired = bowDistance > this.#bowMinDistance ? this.#bowSlot : (this.#weaponSlot ?? this.#bowSlot);
      }
      if (this.#weaponSlot !== undefined && this.#shieldBreakerSlot !== undefined) {
        desired = target.blocking === true ? this.#shieldBreakerSlot : (desired ?? this.#weaponSlot);
      }
      if (desired !== undefined && player.selected_slot !== desired) selectSlot = desired;
    }
    this.#seq += 1;
    return {
      seq: this.#seq,
      lease_ms: this.#leaseMs,
      keys,
      look,
      ...(selectSlot === undefined ? {} : { select_slot: selectSlot }),
    };
  }
}
