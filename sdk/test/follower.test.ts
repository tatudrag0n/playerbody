import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  WaypointFollower,
  normalizeYaw,
  shortestYawDelta,
  yawToTarget,
} from '../src/follower.ts';
import { makeState } from './helpers.ts';

const ALL_FALSE_KEYS = {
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

function assertClose(actual: number, expected: number, epsilon = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${expected} but received ${actual}`,
  );
}

test('Minecraft yaw convention: 0 faces +Z, 90 faces -X, -90 faces +X', () => {
  assert.equal(yawToTarget(0, 1), 0);
  assert.equal(yawToTarget(-1, 0), 90);
  assert.equal(yawToTarget(0, -1), -180);
  assert.equal(yawToTarget(1, 0), -90);

  assert.equal(normalizeYaw(180), -180);
  assert.equal(normalizeYaw(-180), -180);
  assert.equal(normalizeYaw(181), -179);
  assert.equal(normalizeYaw(-181), 179);
  assert.equal(normalizeYaw(540), -180);
  assert.equal(shortestYawDelta(350), -10);
  assert.equal(shortestYawDelta(-350), 10);
  assert.equal(shortestYawDelta(180), -180);
});

test('turn rate is bounded and forward starts only once the commanded yaw is aligned', () => {
  const follower = new WaypointFollower({
    x: 10,
    z: 0,
    turnRateDegPerSec: 120,
    alignmentToleranceDeg: 10,
    initialDtMs: 50,
  });
  let yaw = 0;
  let firstForwardTick: number | undefined;

  for (let tick = 0; tick < 15; tick += 1) {
    const state = makeState(
      {
        position: { x: 0, y: 64, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw,
        pitch: 12.5,
      },
      { now_ms: 1000 + tick * 50 },
    );
    const command = follower.next(state);
    assert.ok(command);
    const step = shortestYawDelta(command.look.yaw - yaw);
    assertClose(step, -6);
    assert.ok(Math.abs(step) <= 6 + 1e-9, 'one 50 ms tick may turn at most 6 degrees');
    assert.equal(command.look.pitch, 12.5);
    yaw = command.look.yaw;

    if (command.keys.forward) {
      firstForwardTick ??= tick;
      assert.equal(command.keys.sprint, true);
      assert.equal(command.keys.back, false);
    } else {
      assert.equal(command.keys.sprint, false);
    }
  }

  assert.equal(firstForwardTick, 13, 'the 14th tick reaches -84 degrees, within 10 degrees of -90');
});

test('turning takes the shortest path across the yaw wrap boundary', () => {
  const follower = new WaypointFollower({
    x: 10,
    z: 0,
    turnRateDegPerSec: 120,
    initialDtMs: 50,
    alignmentToleranceDeg: 1,
  });
  const command = follower.next(makeState({ yaw: 170 }, { now_ms: 1000 }));
  assert.ok(command);
  assertClose(command.look.yaw, 176);
  assert.equal(command.keys.forward, false);
});

test('an aligned follower drives forward and sprints with an increasing seq', () => {
  const follower = new WaypointFollower({ x: 10, z: 0, initialSeq: 4 });
  const state = makeState(
    {
      position: { x: 0, y: 64, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: -90,
      pitch: 15,
    },
    { now_ms: 2000 },
  );

  const first = follower.next(state);
  assert.ok(first);
  assert.equal(first.seq, 5);
  assert.equal(follower.seq, 5);
  assert.equal(first.lease_ms, 250);
  assert.deepEqual(first.look, { yaw: -90, pitch: 15 });
  assert.deepEqual(first.keys, {
    forward: true,
    back: false,
    left: false,
    right: false,
    jump: false,
    sneak: false,
    sprint: true,
    attack: false,
    use: false,
  });

  const second = follower.next({ ...state, now_ms: 2050 });
  assert.ok(second);
  assert.equal(second.seq, 6);
  assert.equal(follower.seq, 6);
  assert.equal(second.keys.forward, true);
  assert.equal(second.keys.sprint, true);
});

test('sprint and lease length are configurable', () => {
  const follower = new WaypointFollower({ x: 10, z: 0, sprint: false, leaseMs: 500 });
  const command = follower.next(makeState({ yaw: -90 }));
  assert.ok(command);
  assert.equal(command.keys.forward, true);
  assert.equal(command.keys.sprint, false);
  assert.equal(command.lease_ms, 500);
});

test('follower always sends attack and use explicitly false for all nine keys', () => {
  const follower = new WaypointFollower({ x: 10, z: 0, stopRadius: 0.5 });
  const cases = [
    { label: 'turning', state: makeState({ yaw: 0 }, { now_ms: 1000 }) },
    { label: 'aligned', state: makeState({ yaw: -90 }, { now_ms: 1050 }) },
    {
      label: 'braking',
      state: makeState(
        { position: { x: 7.5, y: 64, z: 0 }, velocity: { x: 5, y: 0, z: 0 }, yaw: -90 },
        { now_ms: 1100 },
      ),
    },
    {
      label: 'arrived',
      state: makeState({ position: { x: 9.7, y: 64, z: 0 }, yaw: -90 }, { now_ms: 1150 }),
    },
  ];

  for (const { label, state } of cases) {
    const command = follower.next(state);
    assert.ok(command, label);
    assert.equal(command.keys.attack, false, label);
    assert.equal(command.keys.use, false, label);
    assert.equal(Object.keys(command.keys).length, 9, label);
  }
});

test('the follower releases every movement key at the stop radius', () => {
  const follower = new WaypointFollower({ x: 10, z: 0, stopRadius: 0.5 });
  const inside = makeState(
    {
      position: { x: 9.6, y: 64, z: 0 },
      velocity: { x: 2, y: 0, z: 0 },
      yaw: -90,
      on_ground: true,
      horizontal_collision: true,
    },
    { now_ms: 1000 },
  );
  assert.equal(follower.isAtTarget(inside), true);
  assertClose(follower.distanceToTarget(inside) ?? Number.NaN, 0.4);
  const insideCommand = follower.next(inside);
  assert.ok(insideCommand);
  assert.deepEqual(insideCommand.keys, ALL_FALSE_KEYS);
  assert.equal(insideCommand.seq, 1);

  const exactlyOnRadius = makeState(
    {
      position: { x: 9.5, y: 64, z: 0 },
      velocity: { x: 3, y: 0, z: 0 },
      yaw: -90,
      on_ground: true,
      horizontal_collision: true,
    },
    { now_ms: 1050 },
  );
  assert.equal(follower.isAtTarget(exactlyOnRadius), true);
  const edgeCommand = follower.next(exactlyOnRadius);
  assert.ok(edgeCommand);
  assert.deepEqual(edgeCommand.keys, ALL_FALSE_KEYS);
  assert.equal(edgeCommand.seq, 2);
});

test('braking uses velocity projected onto the target direction', () => {
  const basePlayer = {
    position: { x: 7.5, y: 64, z: 0 },
    yaw: -90,
    on_ground: true,
    horizontal_collision: false,
  };
  const options = { x: 10, z: 0, stopRadius: 0.5, brakeDeceleration: 6 };

  // remaining = 2.0; projection = 5 m/s; stopping distance = 5*0.05 + 25/(2*6) = 2.333 m.
  const braking = new WaypointFollower(options).next(
    makeState({ ...basePlayer, velocity: { x: 5, y: 0, z: 0 } }, { now_ms: 1000 }),
  );
  assert.ok(braking);
  assert.equal(braking.keys.forward, false);
  assert.equal(braking.keys.sprint, false);
  assert.equal(braking.keys.back, true);

  const stationary = new WaypointFollower(options).next(
    makeState({ ...basePlayer, velocity: { x: 0, y: 0, z: 0 } }, { now_ms: 1000 }),
  );
  assert.ok(stationary);
  assert.equal(stationary.keys.forward, true);
  assert.equal(stationary.keys.back, false);

  // Five blocks per second sideways does not project toward +X, so it is not a brake.
  const sideways = new WaypointFollower(options).next(
    makeState({ ...basePlayer, velocity: { x: 0, y: 0, z: 5 } }, { now_ms: 1000 }),
  );
  assert.ok(sideways);
  assert.equal(sideways.keys.forward, true);
  assert.equal(sideways.keys.back, false);

  // The same approach speed has more room and must not brake yet.
  const farther = new WaypointFollower(options).next(
    makeState(
      { ...basePlayer, position: { x: 6, y: 64, z: 0 }, velocity: { x: 5, y: 0, z: 0 } },
      { now_ms: 1000 },
    ),
  );
  assert.ok(farther);
  assert.equal(farther.keys.forward, true);
  assert.equal(farther.keys.back, false);

  // Velocity pointing away from the target is never a reason to brake.
  const receding = new WaypointFollower(options).next(
    makeState({ ...basePlayer, velocity: { x: -3, y: 0, z: 0 } }, { now_ms: 1000 }),
  );
  assert.ok(receding);
  assert.equal(receding.keys.forward, true);
  assert.equal(receding.keys.back, false);
});

test('jump is held exactly when on_ground and horizontal_collision are both true before arrival', () => {
  const follower = new WaypointFollower({ x: 10, z: 0 });
  const jumping = follower.next(
    makeState(
      { yaw: -90, on_ground: true, horizontal_collision: true },
      { now_ms: 1000 },
    ),
  );
  assert.ok(jumping);
  assert.equal(jumping.keys.jump, true);

  const airborne = follower.next(
    makeState(
      { yaw: -90, on_ground: false, horizontal_collision: true },
      { now_ms: 1050 },
    ),
  );
  assert.ok(airborne);
  assert.equal(airborne.keys.jump, false);

  const unobstructed = follower.next(
    makeState(
      { yaw: -90, on_ground: true, horizontal_collision: false },
      { now_ms: 1100 },
    ),
  );
  assert.ok(unobstructed);
  assert.equal(unobstructed.keys.jump, false);

  const arrived = new WaypointFollower({ x: 10, z: 0, stopRadius: 0.5 }).next(
    makeState(
      {
        position: { x: 9.7, y: 64, z: 0 },
        yaw: -90,
        on_ground: true,
        horizontal_collision: true,
      },
      { now_ms: 1000 },
    ),
  );
  assert.ok(arrived);
  assert.deepEqual(arrived.keys, ALL_FALSE_KEYS);
});

test('next returns null while disconnected or player-less and does not consume seq', () => {
  const follower = new WaypointFollower({ x: 10, z: 0 });
  assert.equal(
    follower.next(makeState(undefined, { connected: false, player: undefined, now_ms: 1000 })),
    null,
  );
  assert.equal(
    follower.next(makeState(undefined, { connected: true, player: undefined, now_ms: 1020 })),
    null,
  );
  assert.equal(follower.seq, 0);
  assert.equal(follower.isAtTarget(makeState(undefined, { connected: false })), false);
  assert.equal(follower.distanceToTarget(makeState(undefined, { connected: false })), null);

  const first = follower.next(makeState({ yaw: -90 }, { now_ms: 1050 }));
  assert.ok(first);
  assert.equal(first.seq, 1);
  assert.equal(
    follower.next(makeState(undefined, { connected: false, player: undefined, now_ms: 1100 })),
    null,
  );
  const second = follower.next(makeState({ yaw: -90 }, { now_ms: 1150 }));
  assert.ok(second);
  assert.equal(second.seq, 2);
  assert.equal(follower.seq, 2);
});

test('elapsed now_ms controls the per-tick turn budget', () => {
  const follower = new WaypointFollower({
    x: 10,
    z: 0,
    turnRateDegPerSec: 100,
    initialDtMs: 0,
    alignmentToleranceDeg: 1,
  });

  const initial = follower.next(makeState({ yaw: 0 }, { now_ms: 1000 }));
  assert.ok(initial);
  assert.equal(initial.look.yaw, 0, 'the configured zero initial dt performs no turn');

  const after100ms = follower.next(makeState({ yaw: 0 }, { now_ms: 1100 }));
  assert.ok(after100ms);
  assertClose(after100ms.look.yaw, -10);

  const after150ms = follower.next(makeState({ yaw: -10 }, { now_ms: 1150 }));
  assert.ok(after150ms);
  assertClose(after150ms.look.yaw, -15);
});

test('a backwards now_ms reset costs one zero-dt tick and then resumes', () => {
  const follower = new WaypointFollower({
    x: 10,
    z: 0,
    turnRateDegPerSec: 100,
    initialDtMs: 0,
    alignmentToleranceDeg: 1,
  });

  const initial = follower.next(makeState({ yaw: 0 }, { now_ms: 2000 }));
  assert.ok(initial);
  assert.equal(initial.look.yaw, 0);

  const reset = follower.next(makeState({ yaw: 0 }, { now_ms: 100 }));
  assert.ok(reset);
  assert.equal(reset.look.yaw, 0, 'a backwards timestamp does not turn');

  const afterReset = follower.next(makeState({ yaw: 0 }, { now_ms: 150 }));
  assert.ok(afterReset);
  assertClose(afterReset.look.yaw, -5);
});

test('constructor rejects out-of-range control options', () => {
  assert.throws(() => new WaypointFollower({ x: Number.NaN, z: 0 }), RangeError);
  assert.throws(() => new WaypointFollower({ x: 0, z: 0, stopRadius: -0.1 }), RangeError);
  assert.throws(() => new WaypointFollower({ x: 0, z: 0, turnRateDegPerSec: -1 }), RangeError);
  assert.throws(() => new WaypointFollower({ x: 0, z: 0, leaseMs: 49 }), RangeError);
  assert.throws(() => new WaypointFollower({ x: 0, z: 0, leaseMs: 250.5 }), RangeError);
  assert.throws(() => new WaypointFollower({ x: 0, z: 0, brakeDeceleration: 0 }), RangeError);
  assert.throws(() => new WaypointFollower({ x: 0, z: 0, initialSeq: -1 }), RangeError);
});

test('does not brake in midair when a landing target is close', () => {
  const follower = new WaypointFollower({ x: 10, z: 0, stopRadius: 0.5, brakeDeceleration: 6 });
  const airborne = makeState(
    {
      position: { x: 9, y: 65, z: 0 },
      velocity: { x: 5.6, y: 0, z: 0 },
      yaw: -90,
      on_ground: false,
    },
    { now_ms: 1000 },
  );
  const command = follower.next(airborne);
  assert.ok(command);
  assert.equal(command.keys.forward, true);
  assert.equal(command.keys.sprint, true);
  assert.equal(command.keys.back, false);
});
