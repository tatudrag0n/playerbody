/** Shared protocol types for PlayerBody protocol version 0. */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerState {
  name: string;
  position: Vec3;
  /** Blocks per second, from the previous completed tick's displacement (teleport-sized moves become zero). */
  velocity: Vec3;
  yaw: number;
  pitch: number;
  on_ground: boolean;
  sprinting: boolean;
  sneaking: boolean;
  in_water: boolean;
  health: number;
  food: number;
  fall_distance: number;
  tick: number;
  half_width: number;
  height: number;
  eye_height: number;
  horizontal_collision: boolean;
  vertical_collision: boolean;
  /** Additive fields emitted by the current mod; not required by protocol v0. */
  underwater?: boolean;
  riding?: boolean;
  spectator?: boolean;
  selected_slot?: number;
  main_hand?: { item: string; count: number };
  /** Hotbar contents for slots 0..8; nine entries when present. */
  hotbar?: { slot: number; item: string; count: number }[];
  off_hand?: { item: string; count: number };
  /** Current attack cooldown strength, 0..1. */
  attack_strength?: number;
  using_item?: {
    active: boolean;
    item?: { item: string; count: number };
    remaining_ticks?: number;
    ticks_used?: number;
  };
  breaking?: {
    active: boolean;
    progress: number;
    x?: number;
    y?: number;
    z?: number;
  };
}

export interface InputKeys {
  forward?: boolean;
  back?: boolean;
  left?: boolean;
  right?: boolean;
  jump?: boolean;
  sneak?: boolean;
  sprint?: boolean;
  attack?: boolean;
  use?: boolean;
}

export interface Look {
  yaw: number;
  pitch: number;
}

export interface ScreenSlot {
  index: number;
  item: { item: string; count: number };
}

export interface ScreenState {
  container_id: number;
  menu_type: string;
  carried: { item: string; count: number };
  slots: ScreenSlot[];
}

export interface InputState {
  active: boolean;
  seq: number;
  lease_ms: number;
  remaining_ms: number;
  keys: Required<InputKeys>;
}

export interface SenseBlock {
  x: number;
  y: number;
  z: number;
  id: string | number;
  solid: boolean;
  liquid?: boolean;
}

export interface SenseEntity {
  id: string | number;
  type: string;
  x: number;
  y: number;
  z: number;
  distance: number;
  yaw?: number;
  pitch?: number;
  /** Entity hitbox dimensions, in blocks. */
  width?: number;
  height?: number;
  eye_height?: number;
  /** True for entities implementing Minecraft's Enemy interface (client-visible type). */
  hostile?: boolean;
  /** Blocks per second, from the previous completed tick's displacement (teleport-sized moves become zero). */
  velocity?: Vec3;
  /** Creeper-only: 0..1 fuse swelling progress and whether it was ignited by a flint and steel. */
  swelling?: number;
  ignited?: boolean;
  /** Living entities: whether a shield is raised or an item is being used. */
  blocking?: boolean;
  using_item?: boolean;
}

export interface Senses {
  dimension: string;
  game_time: number;
  origin: Vec3;
  blocks: SenseBlock[];
  entities: SenseEntity[];
  looking_at: unknown;
}

export interface WorldState {
  protocol: 0;
  ok: true;
  now_ms: number;
  connected: boolean;
  /** True while an inventory/container screen is open. */
  screen_open?: boolean;
  /** Identifier of the open screen, or null when no screen is open. */
  screen_type?: string | null;
  /** Container screen details while a menu screen is open. */
  screen?: ScreenState | null;
  player?: PlayerState;
  input?: InputState;
  senses?: Senses;
}

export interface HealthResponse {
  ok: boolean;
  protocol?: number;
  [key: string]: unknown;
}

export interface InputRequest {
  seq: number;
  lease_ms?: number;
  keys?: InputKeys;
  look?: Look;
  /** One-shot hotbar slot selection, 0..8. */
  select_slot?: number;
  /** One-shot request to close the currently open screen. */
  close_screen?: boolean;
}

export interface InputAccepted {
  ok: true;
  accepted_seq: number;
  lease_remaining_ms: number;
}

export interface StopResponse {
  ok: boolean;
  [key: string]: unknown;
}

export interface ErrorResponse {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}
