#!/usr/bin/env node

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { BodyClient, BodyHttpError, ParkourFollower, WaypointFollower } from '../sdk/src/index.ts';
import type { InputKeys, WorldState } from '../sdk/src/index.ts';
import { RconClient } from './rcon.ts';
import { generateParkourCourse, type ParkourCourse } from './parkour-courses.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENARIO_FILE = path.join(HERE, 'scenarios.json');
const BENCHMARK_VERSION = '0.2.0';
const POLL_INTERVAL_MS = 50;
const VANILLA_SPRINT_MPS = 5.612;
// Vanilla sprint-jumping adds horizontal momentum; the reference run observed
// 9.612 m/s while airborne. This is still far below teleport-sized movement.
const MAX_PLAUSIBLE_SPEED_MPS = 10.5;
const RCON_ERROR = /^(Unknown or incomplete command|Incorrect argument|Expected |Invalid |Could not )/i;

interface Waypoint { x: number; z: number }
interface Targets {
  maxTimeMs?: number;
  maxHealthLost?: number;
  maxLeaseGapSamples?: number;
  maxStepPerTick?: number;
}
interface Scenario {
  id: string;
  title: string;
  description: string;
  start: [number, number, number, number, number];
  waypoints: Waypoint[];
  stopRadius: number;
  timeoutMs: number;
  setup: string[];
  targets?: Targets;
  controller?: 'waypoint' | 'parkour';
  course?: ParkourCourse;
  follower?: {
    turnRateDegPerSec?: number;
    alignmentToleranceDeg?: number;
    leaseMs?: number;
    sprint?: boolean;
    lookAhead?: number;
    jumpTriggerDistance?: number;
    landingSearch?: number;
    maxGapJump?: number;
    minJumpSpeed?: number;
    probeStep?: number;
    targetY?: number;
    brakeDeceleration?: number;
    passThroughBrakeDeceleration?: number;
  };
}
interface ScenarioFile {
  version: number;
  vanillaReference: { walkMps: number; sprintMps: number };
  arena: {
    forceload: number[];
    clearFrom: number[];
    clearTo: number[];
    floorFrom: number[];
    floorTo: number[];
    floorBlock: string;
  };
  defaults: { stopRadius: number; timeoutMs: number; follower: { turnRateDegPerSec: number; alignmentToleranceDeg: number; leaseMs: number } };
  scenarios: Scenario[];
}

interface CliOptions {
  scenarioIds: string[];
  randomCount: number;
  seedStart: number;
  out: string | null;
  url: string;
  tokenFile?: string;
  rconHost: string;
  rconPort: number;
  rconPassword?: string;
  rconPasswordFile?: string;
  help: boolean;
  list: boolean;
}

interface ScenarioResult {
  id: string;
  title: string;
  passed: boolean;
  success: boolean;
  reason: string;
  error?: string;
  checks: Record<string, boolean>;
  metrics: Record<string, number | boolean | null>;
  waypointTimesMs: number[];
  start: { x: number; y: number; z: number; yaw: number; tick: number };
  end: { x: number; y: number; z: number; yaw: number; tick: number } | null;
  settled: { x: number; y: number; z: number; distanceToFinalWaypoint: number } | null;
  course?: ParkourCourse;
}

function usage(): string {
  return [
    'Playerbody Movement Benchmark v0.1',
    '',
    'Usage: node benchmarks/run.ts [options]',
    '',
    'Options:',
    '  --scenario ID[,ID...]     Run only the named scenario(s). Default: all.',
    '  --random N                Generate N seeded held-out parkour courses instead of fixed scenarios.',
    '  --seed-start N            First seed for --random. Default: 1.',
    '  --out PATH                Write the JSON report to PATH.',
    '  --url URL                 BodyLink base URL. Default: http://127.0.0.1:8734',
    '  --token-file PATH         BodyLink token file (otherwise SDK token discovery).',
    '  --rcon-host HOST          RCON host. Default: 127.0.0.1',
    '  --rcon-port PORT          RCON port. Default: 25575',
    '  --rcon-password VALUE     RCON password (prefer the environment variable).',
    '  --rcon-password-file PATH File containing the RCON password.',
    '  --list                    List scenarios and exit.',
    '  --help                    Show this help.',
    '',
    'The RCON password is read from --rcon-password, --rcon-password-file, or',
    'PLAYERBODY_RCON_PASSWORD. RCON is used only for deterministic world setup',
    'and teleporting to the start; it is never used for agent actions.'
  ].join('\n');
}

function parseCli(argv: string[]): CliOptions {
  const options: CliOptions = {
    scenarioIds: [],
    randomCount: 0,
    seedStart: 1,
    out: null,
    url: 'http://127.0.0.1:8734',
    rconHost: '127.0.0.1',
    rconPort: 25575,
    help: false,
    list: false
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    const next = (): string => {
      const value = argv[++index];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      return value;
    };
    const [flag, inline] = arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const value = (): string => inline ?? next();

    switch (flag) {
      case '--scenario':
        options.scenarioIds.push(...value().split(',').map((id) => id.trim()).filter(Boolean));
        break;
      case '--random': {
        const parsed = Number(value());
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) throw new Error('--random must be an integer from 1 to 100');
        options.randomCount = parsed;
        break;
      }
      case '--seed-start': {
        const parsed = Number(value());
        if (!Number.isInteger(parsed) || parsed < 0) throw new Error('--seed-start must be a non-negative integer');
        options.seedStart = parsed;
        break;
      }
      case '--out':
        options.out = value();
        break;
      case '--url':
        options.url = value();
        break;
      case '--token-file':
        options.tokenFile = value();
        break;
      case '--rcon-host':
        options.rconHost = value();
        break;
      case '--rcon-port': {
        const parsed = Number(value());
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) throw new Error('--rcon-port must be an integer from 1 to 65535');
        options.rconPort = parsed;
        break;
      }
      case '--rcon-password':
        options.rconPassword = value();
        break;
      case '--rcon-password-file':
        options.rconPasswordFile = value();
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--list':
        options.list = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

async function resolveRconPassword(options: CliOptions): Promise<string> {
  if (options.rconPassword) return options.rconPassword;
  if (options.rconPasswordFile) {
    const password = (await readFile(options.rconPasswordFile, 'utf8')).trim();
    if (!password) throw new Error('RCON password file is empty');
    return password;
  }
  const fromEnv = process.env.PLAYERBODY_RCON_PASSWORD;
  if (fromEnv) return fromEnv;
  throw new Error('RCON password required: use --rcon-password, --rcon-password-file, or PLAYERBODY_RCON_PASSWORD');
}

function isRconError(response: string): boolean {
  return RCON_ERROR.test(response.trim());
}

async function rconCommand(rcon: RconClient, command: string): Promise<string> {
  const response = await rcon.command(command);
  if (isRconError(response)) {
    throw new Error(`RCON rejected '${command}': ${response}`);
  }
  return response;
}

function horizontalDistance(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function isConnected(state: WorldState): state is WorldState & { player: NonNullable<WorldState['player']> } {
  return state.connected && state.player !== undefined;
}

async function closeAnyScreen(client: BodyClient, timeoutMs = 2000): Promise<void> {
  let state = await client.state();
  if (!state.screen_open) return;
  await client.input({ seq: 0, lease_ms: 250, keys: {}, close_screen: true });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    state = await client.state();
    if (!state.screen_open) return;
    await sleep(50);
  }
  throw new Error(`A client screen stayed open: ${state.screen_type ?? 'unknown'}`);
}

async function waitForStart(client: BodyClient, scenario: Scenario): Promise<WorldState> {
  const [sx, sy, sz] = scenario.start;
  const deadline = Date.now() + 6000;
  let last: WorldState | undefined;
  let stableSamples = 0;
  while (Date.now() < deadline) {
    const state = await client.state();
    last = state;
    if (isConnected(state)) {
      const player = state.player;
      const distance = Math.hypot(player.position.x - sx, player.position.z - sz);
      const speed = Math.hypot(player.velocity.x, player.velocity.z);
      if (distance < 0.35 && Math.abs(player.position.y - sy) < 0.35 && player.on_ground && speed < 0.08) {
        stableSamples++;
        if (stableSamples >= 2) return state;
      } else {
        stableSamples = 0;
      }
    }
    await sleep(POLL_INTERVAL_MS);
  }
  const position = last?.player?.position;
  throw new Error(`Player did not settle at the start position; last position was ${JSON.stringify(position)}`);
}

async function setupArena(rcon: RconClient, playerName: string, file: ScenarioFile, scenario: Scenario): Promise<void> {
  const arena = file.arena;
  const start = scenario.start;
  const commands = [
    `forceload add ${arena.forceload.join(' ')}`,
    'difficulty peaceful',
    'time set day',
    'weather clear',
    // Keep the player off the arena while the next course is cleared/built.
    'fill 8 250 -5 12 250 -2 minecraft:stone',
    `tp ${playerName} 10.5 251 -3.5 0 0`,
    `fill ${arena.clearFrom.join(' ')} ${arena.clearTo.join(' ')} minecraft:air`,
    `fill ${arena.floorFrom.join(' ')} ${arena.floorTo.join(' ')} ${arena.floorBlock}`,
    ...scenario.setup,
    `tp ${playerName} ${start[0]} ${start[1]} ${start[2]} ${start[3]} ${start[4]}`
  ];
  for (const command of commands) {
    await rconCommand(rcon, command.replaceAll('{player}', playerName));
  }
}

function emptyMetrics(): Record<string, number | boolean | null> {
  return {
    time_ms: 0,
    game_ticks: 0,
    path_length_m: 0,
    ideal_path_length_m: 0,
    avg_speed_mps: 0,
    max_speed_mps: 0,
    speed_ratio_vs_sprint: 0,
    path_efficiency: 0,
    max_step_per_tick: 0,
    collision_samples: 0,
    jump_inputs: 0,
    airborne_events: 0,
    lease_gap_samples: 0,
    state_samples: 0,
    input_count: 0,
    health_lost: 0,
    min_health: 0,
    min_y: 0,
    settled_distance_to_target_m: null
  };
}

function summarizeState(state: WorldState): { x: number; y: number; z: number; yaw: number; tick: number } | null {
  if (!isConnected(state)) return null;
  const p = state.player;
  return { x: p.position.x, y: p.position.y, z: p.position.z, yaw: p.yaw, tick: p.tick };
}

async function runScenario(client: BodyClient, rcon: RconClient, playerName: string, file: ScenarioFile, scenario: Scenario): Promise<ScenarioResult> {
  const metrics = emptyMetrics();
  const checks: Record<string, boolean> = {};
  const waypointTimesMs: number[] = [];
  let startState: WorldState | null = null;
  let endState: WorldState | null = null;
  let reason = 'arrived';
  let errorMessage: string | undefined;
  let success = false;
  let measurementStartedAt = 0;
  let settled: ScenarioResult['settled'] = null;

  try {
    await closeAnyScreen(client);
    await setupArena(rcon, playerName, file, scenario);
    await closeAnyScreen(client);
    startState = await waitForStart(client, scenario);
    const startPlayer = startState.player!;
    metrics.min_health = startPlayer.health;
    measurementStartedAt = Date.now();

    let seq = 0;
    let sentAnyInput = false;
    let previous = startState;
    let pathLength = 0;
    let maxSpeed = 0;
    let maxStepPerTick = 0;
    let collisionSamples = 0;
    let jumpInputs = 0;
    let airborneEvents = 0;
    let leaseGapSamples = 0;
    let stateSamples = 0;
    let inputCount = 0;
    let minHealth = startPlayer.health;
    let minY = startPlayer.position.y;
    const deadline = Date.now() + scenario.timeoutMs;

    outer: for (let waypointIndex = 0; waypointIndex < scenario.waypoints.length; waypointIndex++) {
      const waypoint = scenario.waypoints[waypointIndex]!;
      const isFinalWaypoint = waypointIndex === scenario.waypoints.length - 1;
      const passThrough = scenario.controller === 'parkour' && !isFinalWaypoint;
      const followerOptions = {
        ...file.defaults.follower,
        ...(scenario.follower ?? {}),
        x: waypoint.x,
        z: waypoint.z,
        stopRadius: scenario.stopRadius,
        initialSeq: seq,
        ...(passThrough
          ? { brakeDeceleration: scenario.follower?.passThroughBrakeDeceleration ?? 1000 }
          : {})
      };
      const follower = scenario.controller === 'parkour'
        ? new ParkourFollower(followerOptions)
        : new WaypointFollower(followerOptions);

      for (;;) {
        if (Date.now() > deadline) {
          reason = 'timeout';
          break outer;
        }
        const tickStarted = Date.now();
        let state: WorldState;
        try {
          state = await client.state();
        } catch (error) {
          reason = 'error';
          errorMessage = error instanceof Error ? error.message : String(error);
          break outer;
        }
        if (!isConnected(state)) {
          reason = 'disconnected';
          break outer;
        }

        stateSamples++;
        const player = state.player;
        if (sentAnyInput && state.input !== undefined && !state.input.active) {
          leaseGapSamples++;
        }

        const dx = player.position.x - previous.player!.position.x;
        const dz = player.position.z - previous.player!.position.z;
        const step = Math.hypot(dx, dz);
        pathLength += step;
        const tickDelta = player.tick - previous.player!.tick;
        if (tickDelta > 0) {
          maxStepPerTick = Math.max(maxStepPerTick, step / tickDelta);
        }
        maxSpeed = Math.max(maxSpeed, Math.hypot(player.velocity.x, player.velocity.z));
        if (player.horizontal_collision) collisionSamples++;
        if (previous.player!.on_ground && !player.on_ground) airborneEvents++;
        minHealth = Math.min(minHealth, player.health);
        minY = Math.min(minY, player.position.y);

        previous = state;
        endState = state;

        if (player.position.y < startPlayer.position.y - 1.0) {
          reason = 'fell';
          try {
            await rconCommand(rcon, `tp ${playerName} 10.5 251 -3.5 0 0`);
          } catch {
            // The fall is still a failure; preserve the metrics if the safety teleport fails.
          }
          break outer;
        }

        if (follower.isAtTarget(state)) {
          waypointTimesMs.push(Date.now() - measurementStartedAt);
          seq = follower.seq;
          continue outer;
        }

        const command = follower.next(state);
        if (command !== null) {
          try {
            await client.input(command);
          } catch (error) {
            if (error instanceof BodyHttpError && error.status === 409) {
              reason = 'disconnected';
            } else {
              reason = 'error';
              errorMessage = error instanceof Error ? error.message : String(error);
            }
            break outer;
          }
          seq = command.seq;
          sentAnyInput = true;
          inputCount++;
          if (command.keys.jump) jumpInputs++;
        }

        const elapsed = Date.now() - tickStarted;
        if (elapsed < POLL_INTERVAL_MS) {
          await sleep(POLL_INTERVAL_MS - elapsed);
        }
      }
    }

    if (reason === 'arrived') {
      success = true;
    }

    const timeMs = Date.now() - measurementStartedAt;
    let idealPath = 0;
    let previousPoint = { x: startPlayer.position.x, z: startPlayer.position.z };
    for (const waypoint of scenario.waypoints) {
      idealPath += horizontalDistance(previousPoint, waypoint);
      previousPoint = waypoint;
    }

    metrics.time_ms = timeMs;
    metrics.game_ticks = endState?.player ? endState.player.tick - startPlayer.tick : 0;
    metrics.path_length_m = pathLength;
    metrics.ideal_path_length_m = idealPath;
    metrics.avg_speed_mps = timeMs > 0 ? pathLength / (timeMs / 1000) : 0;
    metrics.max_speed_mps = maxSpeed;
    metrics.speed_ratio_vs_sprint = metrics.avg_speed_mps / VANILLA_SPRINT_MPS;
    metrics.path_efficiency = pathLength > 0 ? idealPath / pathLength : 0;
    metrics.max_step_per_tick = maxStepPerTick;
    metrics.collision_samples = collisionSamples;
    metrics.jump_inputs = jumpInputs;
    metrics.airborne_events = airborneEvents;
    metrics.lease_gap_samples = leaseGapSamples;
    metrics.state_samples = stateSamples;
    metrics.input_count = inputCount;
    metrics.health_lost = Math.max(0, startPlayer.health - minHealth);
    metrics.min_health = minHealth;
    metrics.min_y = minY;

    try {
      await client.stop();
    } catch {
      // The scenario result is still useful when stop fails after a disconnect.
    }
    await sleep(400);
    try {
      const settledState = await client.state();
      if (isConnected(settledState)) {
        const finalWaypoint = scenario.waypoints[scenario.waypoints.length - 1]!;
        const settledDistance = horizontalDistance(settledState.player.position, finalWaypoint);
        metrics.settled_distance_to_target_m = settledDistance;
        settled = {
          x: settledState.player.position.x,
          y: settledState.player.position.y,
          z: settledState.player.position.z,
          distanceToFinalWaypoint: settledDistance
        };
      }
    } catch {
      // Leave settled metrics null when the state cannot be read.
    }

    const targets = scenario.targets ?? {};
    checks.success = success;
    checks.stayed_on_course = minY >= startPlayer.position.y - 1.0;
    if (targets.maxTimeMs !== undefined) checks.within_time_target = timeMs <= targets.maxTimeMs;
    if (targets.maxHealthLost !== undefined) checks.health_preserved = metrics.health_lost <= targets.maxHealthLost;
    if (targets.maxLeaseGapSamples !== undefined) checks.lease_continuous = leaseGapSamples <= targets.maxLeaseGapSamples;
    if (targets.maxStepPerTick !== undefined) checks.no_large_position_steps = maxStepPerTick <= targets.maxStepPerTick;
    checks.no_superhuman_speed = maxSpeed <= MAX_PLAUSIBLE_SPEED_MPS;
  } catch (error) {
    reason = 'error';
    errorMessage = error instanceof Error ? error.message : String(error);
    checks.success = false;
  }

  return {
    id: scenario.id,
    title: scenario.title,
    passed: Object.values(checks).every(Boolean) && success,
    success,
    reason,
    ...(errorMessage ? { error: errorMessage } : {}),
    checks,
    metrics,
    waypointTimesMs,
    start: summarizeState(startState ?? ({} as WorldState)) ?? { x: 0, y: 0, z: 0, yaw: 0, tick: 0 },
    end: endState ? summarizeState(endState) : null,
    settled,
    ...(scenario.course ? { course: scenario.course } : {})
  };
}

function scenarioFromCourse(course: ParkourCourse): Scenario {
  const setup = [
    'fill -10 200 -10 30 200 50 minecraft:air',
    ...course.platforms.map((platform) =>
      `fill ${platform.x1} 200 ${platform.z1} ${platform.x2} 200 ${platform.z2} minecraft:stone`)
  ];
  return {
    id: `heldout_${course.seed}`,
    title: `Held-out parkour seed ${course.seed} (gaps ${course.gaps.join('/')})`,
    description: 'Seeded floating-platform course generated from visible-support geometry; not hand-tuned for a seed.',
    start: [10.5, 201, -3.5, 0, 0],
    waypoints: course.waypoints,
    stopRadius: 0.6,
    timeoutMs: 30000,
    setup,
    controller: 'parkour',
    follower: {
      maxGapJump: 3.0,
      jumpTriggerDistance: 0.7,
      lookAhead: 1.2,
      landingSearch: 4.5,
      minJumpSpeed: 3.5,
      targetY: 201,
      turnRateDegPerSec: 1080
    },
    targets: {
      maxTimeMs: 30000,
      maxHealthLost: 0,
      maxLeaseGapSamples: 0,
      maxStepPerTick: 0.6
    },
    course
  };
}

async function main(): Promise<void> {
  let options: CliOptions;
  try {
    options = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    console.log(usage());
    return;
  }

  const file = JSON.parse(await readFile(SCENARIO_FILE, 'utf8')) as ScenarioFile;
  if (options.randomCount > 0 && options.scenarioIds.length > 0) {
    throw new Error('Use --random or --scenario, not both');
  }
  const selected: Scenario[] = options.randomCount > 0
    ? Array.from({ length: options.randomCount }, (_, index) => scenarioFromCourse(generateParkourCourse(options.seedStart + index)))
    : options.scenarioIds.length > 0
      ? file.scenarios.filter((scenario) => options.scenarioIds.includes(scenario.id))
      : file.scenarios;
  if (options.scenarioIds.length > 0) {
    const unknown = options.scenarioIds.filter((id) => !file.scenarios.some((scenario) => scenario.id === id));
    if (unknown.length > 0) throw new Error(`Unknown scenario id(s): ${unknown.join(', ')}`);
  }
  if (options.list) {
    for (const scenario of file.scenarios) console.log(`${scenario.id}\t${scenario.title}`);
    return;
  }
  if (selected.length === 0) throw new Error('No scenarios selected');

  const password = await resolveRconPassword(options);
  const rcon = await RconClient.connect({ host: options.rconHost, port: options.rconPort, password });
  const client = new BodyClient({
    baseUrl: options.url,
    ...(options.tokenFile ? { tokenFile: options.tokenFile } : {})
  });
  const results: ScenarioResult[] = [];

  try {
    const initial = await client.waitForWorld({ timeoutMs: 15000 });
    const playerName = initial.player!.name;
    console.log(`Playerbody Movement Benchmark v${BENCHMARK_VERSION} — player ${playerName}`);
    console.log(`Scenarios: ${selected.map((scenario) => scenario.id).join(', ')}`);
    console.log('');

    for (const scenario of selected) {
      console.log(`Running ${scenario.id} — ${scenario.title}`);
      const result = await runScenario(client, rcon, playerName, file, scenario);
      results.push(result);
      console.log(`  ${result.passed ? 'PASS' : 'FAIL'}  reason=${result.reason}  time=${(result.metrics.time_ms as number / 1000).toFixed(2)}s  avg=${(result.metrics.avg_speed_mps as number).toFixed(2)} m/s  ratio=${(result.metrics.speed_ratio_vs_sprint as number).toFixed(3)}`);
      console.log(`        path=${(result.metrics.path_length_m as number).toFixed(2)}m  maxSpeed=${(result.metrics.max_speed_mps as number).toFixed(2)}  maxStep=${(result.metrics.max_step_per_tick as number).toFixed(3)}  leaseGaps=${result.metrics.lease_gap_samples}  healthLost=${result.metrics.health_lost}`);
      if (result.error) console.log(`        error: ${result.error}`);
      console.log('');
    }
  } finally {
    try { await client.stop(); } catch { /* best effort */ }
    rcon.close();
  }

  const passed = results.filter((result) => result.passed).length;
  console.log(`${passed}/${results.length} scenarios passed the v0.2 acceptance gate.`);
  const report = {
    benchmark: 'Playerbody Movement Benchmark',
    version: BENCHMARK_VERSION,
    generated_at: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    vanilla_reference: file.vanillaReference,
    summary: { total: results.length, passed },
    results
  };
  if (options.out) {
    const outPath = path.resolve(options.out);
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`Report written to ${outPath}`);
  }
  if (passed !== results.length) process.exitCode = 1;
}

await main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
