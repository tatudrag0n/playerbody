import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CombatFollower } from '../src/combat.ts';
import type { SenseEntity, WorldState } from '../src/types.ts';
import { makeState } from './helpers.ts';

function hostile(id: number, x: number, z: number, overrides: Partial<SenseEntity> = {}): SenseEntity {
  return { id, type: 'minecraft:zombie', x, y: 64, z, distance: Math.hypot(x, z), hostile: true, height: 1.95, eye_height: 1.74, ...overrides };
}

function stateWith(entities: SenseEntity[], options: { now_ms?: number; yaw?: number; pitch?: number; looking_at?: unknown; attack_strength?: number; health?: number; hotbar?: { slot: number; item: string; count: number }[]; selected_slot?: number } = {}): WorldState {
  return makeState(
    { yaw: options.yaw ?? 0, pitch: options.pitch ?? 0, ...(options.attack_strength === undefined ? {} : { attack_strength: options.attack_strength }), ...(options.health === undefined ? {} : { health: options.health }), ...(options.hotbar === undefined ? {} : { hotbar: options.hotbar }), ...(options.selected_slot === undefined ? {} : { selected_slot: options.selected_slot }) },
    {
      now_ms: options.now_ms ?? 1000,
      senses: {
        dimension: 'minecraft:overworld',
        game_time: 0,
        origin: { x: 0, y: 64, z: 0 },
        blocks: [],
        entities,
        looking_at: options.looking_at ?? null,
      },
    },
  );
}

test('selects a visible hostile, ignores passive entities, and approaches it', () => {
  const cow: SenseEntity = { id: 99, type: 'minecraft:cow', x: 0, y: 64, z: 2, distance: 2, hostile: false };
  const f = new CombatFollower();
  const command = f.next(stateWith([cow, hostile(7, 0, 5)]));
  assert.ok(command);
  assert.equal(f.targetId, 7);
  assert.equal(command.keys.forward, true);
  assert.equal(command.keys.sprint, true);
  assert.equal(command.keys.attack, false);
});

test('turns to the target and attacks only after the crosshair sees it', () => {
  const f = new CombatFollower({ alignmentToleranceDeg: 20, pitchToleranceDeg: 30 });
  const target = hostile(7, 0, 2.5);
  const first = f.next(stateWith([target], { yaw: 90 }));
  assert.ok(first);
  assert.equal(first.keys.attack, false);
  assert.ok(Math.abs(first.look.yaw) < 90, 'yaw is turning toward the target');

  const aimed = f.next(stateWith([target], { now_ms: 1050, yaw: 0, looking_at: { kind: 'entity', id: 7 } }));
  assert.ok(aimed);
  assert.equal(aimed.keys.attack, true);
});

test('does not swing at a block when the target is not under the crosshair', () => {
  const f = new CombatFollower({ alignmentToleranceDeg: 20, pitchToleranceDeg: 30 });
  const target = hostile(7, 0, 2.5);
  const command = f.next(stateWith([target], { looking_at: { kind: 'block', x: 0, y: 64, z: 1, face: 'north' } }));
  assert.ok(command);
  assert.equal(command.keys.attack, false);
});

test('honors target type filtering and target priority', () => {
  const zombie = hostile(7, 0, 4);
  const skeleton = hostile(8, 2, 5, { type: 'minecraft:skeleton' });
  const priority = new CombatFollower({ targetPriority: ['minecraft:skeleton'] });
  priority.next(stateWith([zombie, skeleton]));
  assert.equal(priority.targetId, 8);

  const onlySpider = new CombatFollower({ targetTypes: ['minecraft:spider'] });
  onlySpider.next(stateWith([zombie, skeleton]));
  assert.equal(onlySpider.targetId, null);
});

test('backs away when a target is too close and returns neutral when no hostile remains', () => {
  const close = new CombatFollower({ alignmentToleranceDeg: 20, pitchToleranceDeg: 30 });
  const near = close.next(stateWith([hostile(7, 0, 0.8)]));
  assert.ok(near);
  assert.equal(near.keys.back, true);

  const none = close.next(stateWith([]));
  assert.ok(none);
  assert.equal(Object.values(none.keys).some(Boolean), false);
  assert.equal(close.targetId, null);
});

test('sends one attack click only when cooldown is full, then releases it', () => {
  const f = new CombatFollower({ alignmentToleranceDeg: 30, pitchToleranceDeg: 40, attackCooldownThreshold: 0.95 });
  const target = hostile(7, 0, 2.5);
  const looking = { kind: 'entity', id: 7 };
  const notReady = f.next(stateWith([target], { now_ms: 1000, looking_at: looking, pitch: 14, attack_strength: 0.5 }));
  assert.ok(notReady);
  assert.equal(notReady.keys.attack, false);

  const first = f.next(stateWith([target], { now_ms: 1050, looking_at: looking, pitch: 14, attack_strength: 0.96 }));
  assert.ok(first);
  assert.equal(first.keys.attack, true);
  const release = f.next(stateWith([target], { now_ms: 1100, looking_at: looking, pitch: 14, attack_strength: 0.3 }));
  assert.ok(release);
  assert.equal(release.keys.attack, false, 'the attack flag must be released after one click');

  const second = f.next(stateWith([target], { now_ms: 1150, looking_at: looking, pitch: 14, attack_strength: 0.96 }));
  assert.ok(second);
  assert.equal(second.keys.attack, true, 'a new click is allowed after the cooldown reset');
});

test('retreats away from a swelling creeper before its fuse completes', () => {
  const f = new CombatFollower({ alignmentToleranceDeg: 20, pitchToleranceDeg: 30 });
  const creeper = hostile(9, 0, 3, { type: 'minecraft:creeper', height: 1.7, swelling: 0.5 });
  const state = makeState({ yaw: 180 }, { now_ms: 1000, senses: { dimension: 'minecraft:overworld', game_time: 0, origin: { x: 0, y: 64, z: 0 }, blocks: [], entities: [creeper], looking_at: { kind: 'entity', id: 9 } } });
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.forward, true);
  assert.equal(command.keys.sprint, true);
  assert.equal(command.keys.attack, false, 'do not hit a swelling creeper');
  assert.ok(Math.abs(command.look.yaw) > 90, 'facing away from the creeper');
});

test('raises an off-hand shield while closing distance and releases it in melee range', () => {
  const f = new CombatFollower({ shield: true, alignmentToleranceDeg: 30, pitchToleranceDeg: 40 });
  const far = hostile(8, 0, 5, { type: 'minecraft:skeleton' });
  const approaching = f.next(stateWith([far], { now_ms: 1000, pitch: 10 }));
  assert.ok(approaching);
  assert.equal(approaching.keys.use, true);
  assert.equal(approaching.keys.forward, true);
  const near = hostile(8, 0, 2.5, { type: 'minecraft:skeleton' });
  const melee = f.next(stateWith([near], { now_ms: 1050, pitch: 14, looking_at: { kind: 'entity', id: 8 } }));
  assert.ok(melee);
  assert.equal(melee.keys.use, false);
  assert.equal(melee.keys.attack, true);
});

test('jumps before attacking in critical-hit mode and only attacks while falling', () => {
  const f = new CombatFollower({ criticalHits: true, alignmentToleranceDeg: 30, pitchToleranceDeg: 40 });
  const target = hostile(7, 0, 2.5);
  const looking = { kind: 'entity', id: 7 };
  const ground = f.next(stateWith([target], { now_ms: 1000, looking_at: looking, pitch: 14, attack_strength: 0.96 }));
  assert.ok(ground);
  assert.equal(ground.keys.jump, true);
  assert.equal(ground.keys.attack, false, 'do not attack before leaving the ground');
  const rising = makeState({ on_ground: false, velocity: { x: 0, y: 0.2, z: 0 }, pitch: 14 }, { now_ms: 1050, senses: { dimension: 'minecraft:overworld', game_time: 0, origin: { x: 0, y: 64, z: 0 }, blocks: [], entities: [target], looking_at: looking } });
  const risingCommand = f.next(rising);
  assert.ok(risingCommand);
  assert.equal(risingCommand.keys.attack, false, 'rising is not a critical hit');
  const falling = makeState({ on_ground: false, velocity: { x: 0, y: -0.2, z: 0 }, pitch: 14 }, { now_ms: 1100, senses: { dimension: 'minecraft:overworld', game_time: 0, origin: { x: 0, y: 64, z: 0 }, blocks: [], entities: [target], looking_at: looking } });
  const fallingCommand = f.next(falling);
  assert.ok(fallingCommand);
  assert.equal(fallingCommand.keys.attack, true);
});

test('includes other players only when targetPlayers is enabled', () => {
  const player: SenseEntity = { id: 42, type: 'minecraft:player', x: 0, y: 64, z: 3, distance: 3, hostile: false, height: 1.8, eye_height: 1.62 };
  const monsterOnly = new CombatFollower();
  monsterOnly.next(stateWith([player]));
  assert.equal(monsterOnly.targetId, null);
  const pvp = new CombatFollower({ targetPlayers: true, alignmentToleranceDeg: 30, pitchToleranceDeg: 40 });
  pvp.next(stateWith([player]));
  assert.equal(pvp.targetId, 42);
});

test('keeps the shield raised between attack clicks when enabled', () => {
  const f = new CombatFollower({ shield: true, shieldBetweenAttacks: true, alignmentToleranceDeg: 30, pitchToleranceDeg: 40, attackCooldownThreshold: 0.95 });
  const target = hostile(7, 0, 2.5);
  const looking = { kind: 'entity', id: 7 };
  const cooling = f.next(stateWith([target], { now_ms: 1000, looking_at: looking, pitch: 14, attack_strength: 0.4 }));
  assert.ok(cooling);
  assert.equal(cooling.keys.use, true);
  const lower = f.next(stateWith([target], { now_ms: 1050, looking_at: looking, pitch: 14, attack_strength: 0.96 }));
  assert.ok(lower);
  assert.equal(lower.keys.attack, false, 'lower the shield first');
  assert.equal(lower.keys.use, false);
  const click = f.next(stateWith([target], { now_ms: 1100, looking_at: looking, pitch: 14, attack_strength: 0.96 }));
  assert.ok(click);
  assert.equal(click.keys.attack, true);
  assert.equal(click.keys.use, false, 'shield is lowered for the attack click');
});

test('eats a golden apple below healBelow and returns to the weapon slot', () => {
  const f = new CombatFollower({ healBelow: 8, healDurationMs: 1800, targetPlayers: true });
  const target = hostile(7, 0, 5);
  const hotbar = [{ slot: 0, item: 'minecraft:iron_sword', count: 1 }, { slot: 2, item: 'minecraft:golden_apple', count: 3 }];
  const start = f.next(stateWith([target], { now_ms: 1000, health: 7, selected_slot: 0, hotbar }));
  assert.ok(start);
  assert.equal(start.select_slot, 2);
  assert.equal(start.keys.use, true);
  assert.equal(start.keys.back, true);
  assert.equal(start.keys.attack, false);
  const mid = f.next(stateWith([target], { now_ms: 1500, health: 7, selected_slot: 2, hotbar }));
  assert.ok(mid);
  assert.equal(mid.select_slot, undefined);
  assert.equal(mid.keys.use, true);
  const done = f.next(stateWith([target], { now_ms: 2800, health: 14, selected_slot: 2, hotbar }));
  assert.ok(done);
  assert.equal(done.select_slot, 0);
  assert.equal(done.keys.use, false);
});

test('does not heal without the configured item', () => {
  const f = new CombatFollower({ healBelow: 8, healDurationMs: 1800 });
  const target = hostile(7, 0, 5);
  const command = f.next(stateWith([target], { now_ms: 1000, health: 7, selected_slot: 0, hotbar: [{ slot: 0, item: 'minecraft:iron_sword', count: 1 }] }));
  assert.ok(command);
  assert.equal(command.select_slot, undefined);
  assert.equal(command.keys.use, false);
  assert.equal(command.keys.forward, true);
});

test('switches to the shield-breaker slot while a player target is blocking', () => {
  const target: SenseEntity = { id: 7, type: 'minecraft:player', x: 0, y: 64, z: 2.5, distance: 2.5, hostile: false, height: 1.8, eye_height: 1.62, blocking: true };
  const f = new CombatFollower({ targetPlayers: true, weaponSlot: 0, shieldBreakerSlot: 1, alignmentToleranceDeg: 30, pitchToleranceDeg: 40 });
  const breaker = f.next(stateWith([target], { selected_slot: 0 }));
  assert.ok(breaker);
  assert.equal(breaker.select_slot, 1);
  const unblocked: SenseEntity = { ...target, blocking: false };
  const sword = f.next(stateWith([unblocked], { selected_slot: 1 }));
  assert.ok(sword);
  assert.equal(sword.select_slot, 0);
});

test('draws and releases a bow at a distant player target', () => {
  const target: SenseEntity = { id: 7, type: 'minecraft:player', x: 0, y: 64, z: 10, distance: 10, hostile: false, height: 1.8, eye_height: 1.62, velocity: { x: 0, y: 0, z: 0 } };
  const f = new CombatFollower({ targetPlayers: true, bowSlot: 0, weaponSlot: 1, bowMinDistance: 5, bowDrawMs: 1000, bowCooldownMs: 500, alignmentToleranceDeg: 30, pitchToleranceDeg: 40 });
  const draw = f.next(stateWith([target], { now_ms: 1000, selected_slot: 0 }));
  assert.ok(draw);
  assert.equal(draw.keys.use, true);
  assert.equal(draw.keys.attack, false);
  const release = f.next(stateWith([target], { now_ms: 2000, selected_slot: 0 }));
  assert.ok(release);
  assert.equal(release.keys.use, false);
  const cooldown = f.next(stateWith([target], { now_ms: 2100, selected_slot: 0 }));
  assert.ok(cooldown);
  assert.equal(cooldown.keys.use, false);
  const again = f.next(stateWith([target], { now_ms: 2600, selected_slot: 0 }));
  assert.ok(again);
  assert.equal(again.keys.use, true);
  assert.ok(Number.isFinite(again.look.pitch));
});

test('switches from bow to the melee weapon inside bowMinDistance', () => {
  const target: SenseEntity = { id: 7, type: 'minecraft:player', x: 0, y: 64, z: 3, distance: 3, hostile: false, height: 1.8, eye_height: 1.62 };
  const f = new CombatFollower({ targetPlayers: true, bowSlot: 0, weaponSlot: 1, bowMinDistance: 5, alignmentToleranceDeg: 30, pitchToleranceDeg: 40 });
  const command = f.next(stateWith([target], { now_ms: 1000, selected_slot: 0 }));
  assert.ok(command);
  assert.equal(command.select_slot, 1);
});

test('can target a passive end crystal while keeping dragon parts excluded', () => {
  const crystal: SenseEntity = { id: 30, type: 'minecraft:end_crystal', x: 20, y: 90, z: 0, distance: 20, hostile: false, height: 2, width: 2 };
  const part: SenseEntity = { id: 31, type: 'minecraft:ender_dragon', x: 0, y: 80, z: 0, distance: 10, hostile: false, height: 2, width: 2 };
  const main: SenseEntity = { id: 32, type: 'minecraft:ender_dragon', x: 0, y: 80, z: 0, distance: 10, hostile: true, height: 8, width: 16 };
  const f = new CombatFollower({ targetTypes: ['minecraft:ender_dragon'], targetPassiveTypes: ['minecraft:end_crystal'], targetPriority: ['minecraft:end_crystal'], maxTargetDistance: 128, alignmentToleranceDeg: 30, pitchToleranceDeg: 40 });
  f.next(stateWith([part, main, crystal], { now_ms: 1000 }));
  assert.equal(f.targetId, 30);
});
