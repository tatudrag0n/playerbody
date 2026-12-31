import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ParkourFollower } from '../src/parkour.ts';
import type { SenseBlock, WorldState } from '../src/types.ts';
import { makeState } from './helpers.ts';

const FLOOR_Y = 63;
const FEET_Y = 64;

function floorBlocks(gapStart: number | null, gapEnd: number | null, endZ = 20): SenseBlock[] {
  const blocks: SenseBlock[] = [];
  for (let z = -2; z <= endZ; z += 1) {
    if (gapStart !== null && gapEnd !== null && z >= gapStart && z < gapEnd) continue;
    for (let x = -1; x <= 1; x += 1) {
      blocks.push({ x, y: FLOOR_Y, z, id: 'minecraft:stone', solid: true });
    }
  }
  return blocks;
}

function gapState(z: number, options: { blocks?: SenseBlock[]; onGround?: boolean; velocityZ?: number; yaw?: number; horizontalCollision?: boolean } = {}): WorldState {
  const blocks = options.blocks ?? floorBlocks(3, 5);
  return makeState(
    {
      position: { x: 0.5, y: FEET_Y, z },
      velocity: { x: 0, y: 0, z: options.velocityZ ?? 5.6 },
      yaw: options.yaw ?? 0,
      pitch: 0,
      on_ground: options.onGround ?? true,
      horizontal_collision: options.horizontalCollision ?? false,
    },
    {
      now_ms: 1000,
      senses: {
        dimension: 'minecraft:overworld',
        game_time: 0,
        origin: { x: 0, y: FEET_Y, z: Math.floor(z) },
        blocks,
        entities: [],
        looking_at: null,
      },
    },
  );
}

function follower(maxGapJump = 3): ParkourFollower {
  return new ParkourFollower({
    x: 0.5,
    z: 15,
    turnRateDegPerSec: 540,
    alignmentToleranceDeg: 15,
    initialDtMs: 50,
    maxGapJump,
  });
}

test('detects a two-block gap and jumps at the trigger distance', () => {
  const f = follower();
  const far = f.next(gapState(2.3));
  assert.ok(far);
  assert.equal(far.keys.jump, false, '0.7 blocks from the edge is too early');
  assert.equal(far.keys.forward, true);

  const analysis = f.analyzeGap(gapState(2.5));
  assert.equal(analysis.action, 'jump');
  assert.equal(analysis.edgeDistance, 0.5);
  assert.equal(analysis.landingDistance, 2.5);
  assert.equal(analysis.gapWidth, 2.0);
  const atEdge = f.next(gapState(2.5));
  assert.ok(atEdge);
  assert.equal(atEdge.keys.jump, true);
  assert.equal(atEdge.keys.forward, true);
  assert.equal(atEdge.keys.sprint, true);
});

test('detects a three-block gap as jumpable', () => {
  const f = follower();
  const analysis = f.analyzeGap(gapState(2.5, { blocks: floorBlocks(3, 6) }));
  assert.equal(analysis.action, 'jump');
  assert.equal(analysis.gapWidth, 3.0);
  const command = f.next(gapState(2.5, { blocks: floorBlocks(3, 6) }));
  assert.ok(command);
  assert.equal(command.keys.jump, true);
});

test('brakes instead of jumping across a four-block gap', () => {
  const f = follower(3);
  const state = gapState(2.5, { blocks: floorBlocks(3, 7) });
  const analysis = f.analyzeGap(state);
  assert.equal(analysis.action, 'unsafe');
  assert.equal(analysis.gapWidth, 4.0);
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.forward, false);
  assert.equal(command.keys.sprint, false);
  assert.equal(command.keys.back, true);
  assert.equal(command.keys.jump, false);
});

test('brakes when no landing block is visible within the search range', () => {
  const f = follower();
  const state = gapState(1.5, { blocks: floorBlocks(2, 999, 2) });
  const analysis = f.analyzeGap(state);
  assert.equal(analysis.action, 'unsafe');
  assert.equal(analysis.landingDistance, null);
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.forward, false);
  assert.equal(command.keys.back, true);
});

test('does not jump while airborne', () => {
  const f = follower();
  const state = gapState(2.5, { onGround: false });
  assert.equal(f.analyzeGap(state).action, 'none');
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.jump, false);
});

test('does not jump when there is no gap in front of the target', () => {
  const f = follower();
  const state = gapState(2.5, { blocks: floorBlocks(null, null) });
  assert.equal(f.analyzeGap(state).action, 'none');
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.jump, false);
  assert.equal(command.keys.forward, true);
});

test('preserves the base step-up jump on horizontal collision', () => {
  const f = follower();
  const state = gapState(2.5, { blocks: floorBlocks(null, null), horizontalCollision: true });
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.jump, true);
});

test('brakes before a gap when too slow to jump it', () => {
  const f = follower();
  const state = gapState(2.5, { velocityZ: 2.0 });
  assert.equal(f.analyzeGap(state).action, 'unsafe');
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.forward, false);
  assert.equal(command.keys.back, true);
});

test('does not gap-jump before the follower has aligned with the target', () => {
  const f = follower();
  const state = gapState(2.5, { yaw: 180 });
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.forward, false);
  assert.equal(command.keys.jump, false);
});

test('parkour arrival requires being on the ground at the target height', () => {
  const f = new ParkourFollower({ x: 0.5, z: 15, stopRadius: 0.5, targetY: 64 });
  const onTarget = gapState(14.6);
  assert.equal(f.isAtTarget(onTarget), true);
  const airborne = gapState(14.6, { onGround: false });
  assert.equal(f.isAtTarget(airborne), false);
  const wrongHeight = {
    ...onTarget,
    player: { ...onTarget.player!, position: { ...onTarget.player!.position, y: 63 } },
  };
  assert.equal(f.isAtTarget(wrongHeight), false);
});

test('keeps moving toward a horizontal target while airborne instead of going neutral', () => {
  const f = new ParkourFollower({ x: 0.5, z: 15, stopRadius: 0.6, targetY: 64 });
  const state = gapState(14.8, { blocks: floorBlocks(null, null), onGround: false, velocityZ: 5.6 });
  assert.equal(f.isAtTarget(state), false);
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.forward, true);
  assert.equal(command.keys.sprint, true);
});

test('allows a small measurement overshoot at the maximum gap width', () => {
  const f = new ParkourFollower({ x: 0.5, z: 15, maxGapJump: 2.9, jumpTriggerDistance: 0.8 });
  const state = gapState(2.5, { blocks: floorBlocks(3, 6) });
  // A real three-block gap can be measured slightly above maxGapJump because of
  // the 0.05-block probe grid; the controller allows two probe steps of error.
  const analysis = f.analyzeGap(state);
  assert.ok(analysis.gapWidth !== null && analysis.gapWidth > 2.9);
  assert.equal(analysis.action, 'jump');
});

test('a gap jump takes precedence over base braking at the target', () => {
  const f = new ParkourFollower({ x: 0.5, z: 5.6, stopRadius: 0.5, targetY: 64, jumpTriggerDistance: 0.8 });
  const state = gapState(2.5); // 0.5 before a 2-block gap, landing starts at z=5
  const command = f.next(state);
  assert.ok(command);
  assert.equal(command.keys.jump, true);
  assert.equal(command.keys.forward, true);
  assert.equal(command.keys.sprint, true);
  assert.equal(command.keys.back, false);
});
