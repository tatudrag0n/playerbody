import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CombatFollower } from '../src/combat.ts';
import type { SenseEntity, WorldState } from '../src/types.ts';
import { makeState } from './helpers.ts';

function hostile(id: number, x: number, z: number, overrides: Partial<SenseEntity> = {}): SenseEntity {
  return { id, type: 'minecraft:zombie', x, y: 64, z, distance: Math.hypot(x, z), hostile: true, height: 1.95, eye_height: 1.74, ...overrides };
}

function stateWith(entities: SenseEntity[], options: { now_ms?: number; yaw?: number; pitch?: number; looking_at?: unknown; attack_strength?: number } = {}): WorldState {
  return makeState(
    { yaw: options.yaw ?? 0, pitch: options.pitch ?? 0, ...(options.attack_strength === undefined ? {} : { attack_strength: options.attack_strength }) },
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
