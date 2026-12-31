import { BodyHttpError, WaitForWorldTimeoutError } from './client.ts';
import type { BodyClient } from './client.ts';
import {
  DEFAULT_STOP_RADIUS,
  WaypointFollower,
  type WaypointFollowerOptions,
} from './follower.ts';
import { sleep } from './sleep.ts';
import type { Vec3, WorldState } from './types.ts';

export const DEFAULT_WALK_TIMEOUT_MS = 30_000;
export const DEFAULT_WALK_POLL_INTERVAL_MS = 50;

export type WalkReason = 'arrived' | 'timeout' | 'aborted';

export interface WalkErrorInfo {
  code: string;
  message: string;
  status?: number;
  serverCode?: string;
}

export interface WalkResult {
  ok: boolean;
  reached: boolean;
  reason: WalkReason;
  target: { x: number; z: number };
  stopRadius: number;
  position: Vec3 | null;
  distance: number | null;
  elapsedMs: number;
  seq: number;
  error?: WalkErrorInfo;
}

export interface WalkToOptions {
  x: number;
  z: number;
  stopRadius?: number;
  timeoutMs?: number;
  pollIntervalMs?: number;
  signal?: AbortSignal;
  followerOptions?: Omit<WaypointFollowerOptions, 'x' | 'z' | 'stopRadius'>;
}

interface DeadlineSignal {
  signal: AbortSignal;
  expired: () => boolean;
  dispose: () => void;
}

function createDeadlineSignal(signal: AbortSignal | undefined, deadline: number): DeadlineSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error('Walk deadline exceeded'));
  }, Math.max(0, deadline - Date.now()));
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  return {
    signal: combined,
    expired: () => controller.signal.aborted,
    dispose: () => clearTimeout(timer),
  };
}

function abortMessage(signal: AbortSignal | undefined): string {
  const reason: unknown = signal?.reason;
  if (reason instanceof Error && reason.message.length > 0) return reason.message;
  if (typeof reason === 'string' && reason.length > 0) return reason;
  return 'Walk aborted';
}

/**
 * Walk toward (x, z) using one state poll and at most one input POST per 50 ms tick.
 *
 * The first connected state comes from client.waitForWorld(). A timeout or abort
 * is returned as a WalkResult rather than thrown. HTTP, token, and other errors
 * are thrown to the caller. A 409 input race (the world went away) is retried on
 * the next poll. The caller remains responsible for POST /v0/stop.
 */
export async function walkTo(client: BodyClient, options: WalkToOptions): Promise<WalkResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_WALK_TIMEOUT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_WALK_POLL_INTERVAL_MS;
  const stopRadius = options.stopRadius ?? DEFAULT_STOP_RADIUS;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new RangeError('timeoutMs must be a finite number greater than or equal to 0');
  }
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
    throw new RangeError('pollIntervalMs must be a finite number greater than 0');
  }

  const signal = options.signal;
  const follower = new WaypointFollower({
    ...(options.followerOptions ?? {}),
    x: options.x,
    z: options.z,
    stopRadius,
  });
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  let lastConnectedState: WorldState | undefined;

  const result = (reason: WalkReason, error?: WalkErrorInfo): WalkResult => {
    const player = lastConnectedState?.player;
    const value: WalkResult = {
      ok: reason === 'arrived',
      reached: reason === 'arrived',
      reason,
      target: { x: options.x, z: options.z },
      stopRadius,
      position: player ? { ...player.position } : null,
      distance: lastConnectedState ? follower.distanceToTarget(lastConnectedState) : null,
      elapsedMs: Date.now() - startedAt,
      seq: follower.seq,
    };
    if (error) value.error = error;
    return value;
  };
  const aborted = (): WalkResult => result('aborted', {
    code: 'aborted',
    message: abortMessage(signal),
  });
  const timedOut = (): WalkResult => result('timeout', {
    code: 'timeout',
    message: `Timed out after ${timeoutMs} ms waiting to reach (${options.x}, ${options.z})`,
  });

  if (signal?.aborted) return aborted();
  if (Date.now() >= deadline) return timedOut();

  try {
    lastConnectedState = await client.waitForWorld({
      timeoutMs: Math.max(0, deadline - Date.now()),
      pollIntervalMs,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) return aborted();
    if (error instanceof WaitForWorldTimeoutError || Date.now() >= deadline) return timedOut();
    throw error;
  }

  for (;;) {
    if (signal?.aborted) return aborted();
    if (Date.now() >= deadline) return timedOut();

    const tickStartedAt = Date.now();
    const tick = createDeadlineSignal(signal, deadline);
    try {
      let state: WorldState;
      try {
        state = await client.state(tick.signal);
      } catch (error) {
        if (signal?.aborted) return aborted();
        if (tick.expired() || Date.now() >= deadline) return timedOut();
        throw error;
      }

      if (state.connected && state.player) {
        lastConnectedState = state;
        if (follower.isAtTarget(state)) return result('arrived');

        const command = follower.next(state);
        if (command !== null) {
          try {
            await client.input(command, tick.signal);
          } catch (error) {
            if (signal?.aborted) return aborted();
            if (tick.expired() || Date.now() >= deadline) return timedOut();
            // A 409 means the world disappeared between state and input. Poll again.
            if (!(error instanceof BodyHttpError && error.status === 409)) throw error;
          }
        }
      }
    } finally {
      tick.dispose();
    }

    if (signal?.aborted) return aborted();
    const now = Date.now();
    if (now >= deadline) return timedOut();
    const waitMs = pollIntervalMs - (now - tickStartedAt);
    if (waitMs > 0) {
      try {
        await sleep(Math.min(waitMs, deadline - now), signal);
      } catch {
        if (signal?.aborted) return aborted();
      }
      if (Date.now() >= deadline) return timedOut();
    }
  }
}
