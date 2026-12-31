import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { BodyClient, BodyHttpError, CombatFollower } from '../sdk/src/index.ts';
import type { CombatFollowerOptions } from '../sdk/src/index.ts';
import type { WorldState } from '../sdk/src/types.ts';
import { RconClient } from './rcon.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENARIO_FILE = path.join(HERE, 'combat-scenarios.json');
const COMBAT_BENCHMARK_VERSION = '0.1.0';
const POLL_INTERVAL_MS = 50;
// Enderman knockback is a vanilla impulse and can exceed the sprint-jump gate.
const MAX_PLAUSIBLE_SPEED_MPS = 15.0;
const MAX_STEP_PER_TICK = 0.6;
const RCON_ERROR = /^(Unknown or incomplete command|Incorrect argument|Expected |Invalid |Could not )/i;

interface MobSpawn { type: string; x: number; z: number }
interface CombatScenario {
  id: string; title: string; description?: string; mobs: MobSpawn[];
  timeoutMs?: number; maxTimeMs?: number; follower?: Partial<CombatFollowerOptions>;
  helmet?: string; offhand?: string;
}
interface CombatScenarioFile {
  version: number;
  defaults: { timeoutMs: number; maxTimeMs: number; follower: Partial<CombatFollowerOptions> };
  arena: { forceload: number[]; playerStart: number[] };
  scenarios: CombatScenario[];
}
interface CliOptions {
  scenarioIds: string[]; repeat: number; latencyMs: number; out: string | null; url: string; tokenFile?: string;
  rconHost: string; rconPort: number; rconPassword?: string; rconPasswordFile?: string;
  list: boolean; help: boolean;
}

function usage(): string {
  return [
    'Usage: node benchmarks/combat.ts [options]',
    '',
    'Options:',
    '  --scenario ID[,ID...]     Run only the named combat scenario(s). Default: all.',
    '  --repeat N                Repeat each selected scenario N times. Default: 1.',
    '  --latency-ms N            Artificial delay between state and input, in ms. Default: 0.',
    '  --out PATH                Write the JSON report to PATH.',
    '  --url URL                 BodyLink base URL. Default: http://127.0.0.1:8734',
    '  --token-file PATH         BodyLink token file (otherwise SDK token discovery).',
    '  --rcon-host HOST          RCON host. Default: 127.0.0.1',
    '  --rcon-port PORT          RCON port. Default: 25575',
    '  --rcon-password PW        RCON password (prefer file/env).',
    '  --rcon-password-file PATH RCON password file.',
    '  --list                    List scenarios.',
    '  --help, -h                Show this help.',
  ].join('\n');
}

function parseCli(argv: string[]): CliOptions {
  const options: CliOptions = { scenarioIds: [], repeat: 1, latencyMs: 0, out: null, url: 'http://127.0.0.1:8734', rconHost: '127.0.0.1', rconPort: 25575, list: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const value = (): string => { if (i + 1 >= argv.length) throw new Error(`${arg} requires a value`); return argv[++i]!; };
    switch (arg) {
      case '--scenario': options.scenarioIds.push(...value().split(',').map((id) => id.trim()).filter(Boolean)); break;
      case '--repeat': { const n = Number(value()); if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error('--repeat must be an integer from 1 to 20'); options.repeat = n; break; }
      case '--latency-ms': { const n = Number(value()); if (!Number.isInteger(n) || n < 0 || n > 1000) throw new Error('--latency-ms must be an integer from 0 to 1000'); options.latencyMs = n; break; }
      case '--out': options.out = value(); break;
      case '--url': options.url = value(); break;
      case '--token-file': options.tokenFile = value(); break;
      case '--rcon-host': options.rconHost = value(); break;
      case '--rcon-port': { const n = Number(value()); if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('--rcon-port must be an integer from 1 to 65535'); options.rconPort = n; break; }
      case '--rcon-password': options.rconPassword = value(); break;
      case '--rcon-password-file': options.rconPasswordFile = value(); break;
      case '--list': options.list = true; break;
      case '--help': case '-h': options.help = true; break;
      default: throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

async function resolveRconPassword(options: CliOptions): Promise<string> {
  if (options.rconPassword) return options.rconPassword;
  if (options.rconPasswordFile) { const p = (await readFile(options.rconPasswordFile, 'utf8')).trim(); if (!p) throw new Error('RCON password file is empty'); return p; }
  const env = process.env.PLAYERBODY_RCON_PASSWORD;
  if (env) return env;
  throw new Error('RCON password required: use --rcon-password, --rcon-password-file, or PLAYERBODY_RCON_PASSWORD');
}

async function rconCommand(rcon: RconClient, command: string): Promise<string> {
  const response = await rcon.command(command);
  if (RCON_ERROR.test(response.trim())) throw new Error(`RCON rejected '${command}': ${response}`);
  return response;
}

async function rconSoft(rcon: RconClient, command: string): Promise<string> {
  try { return await rcon.command(command); } catch { return ''; }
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

async function waitForStart(client: BodyClient, start: number[]): Promise<WorldState> {
  const [sx, sy, sz] = start;
  const deadline = Date.now() + 6000;
  let last: WorldState | undefined; let stable = 0;
  while (Date.now() < deadline) {
    const state = await client.state(); last = state;
    if (isConnected(state)) {
      const p = state.player; const distance = Math.hypot(p.position.x - sx!, p.position.z - sz!); const speed = Math.hypot(p.velocity.x, p.velocity.z);
      if (distance < 0.35 && Math.abs(p.position.y - sy!) < 0.35 && p.on_ground && speed < 0.08) { stable += 1; if (stable >= 2) return state; } else { stable = 0; }
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`Player did not settle at the combat start; last position was ${JSON.stringify(last?.player?.position)}`);
}

const ARENA_COMMANDS = [
  'difficulty normal', 'time set midnight', 'weather clear',
  'gamerule spawn_mobs false', 'gamerule spawn_monsters false', 'gamerule spawn_patrols false',
  'gamerule advance_time false', 'gamerule advance_weather false',
  'gamerule mob_griefing false', 'gamerule keep_inventory true', 'gamerule immediate_respawn true',
  'fill 0 201 -10 20 205 10 minecraft:air',
  'fill 1 200 -9 19 200 9 minecraft:stone',
  'fill 1 201 -9 19 204 -9 minecraft:stone',
  'fill 1 201 9 19 204 9 minecraft:stone',
  'fill 1 201 -9 1 204 9 minecraft:stone',
  'fill 19 201 -9 19 204 9 minecraft:stone',
  'fill 1 205 -9 19 205 9 minecraft:stone',
];

async function setupArena(rcon: RconClient, playerName: string, file: CombatScenarioFile, scenario: CombatScenario): Promise<void> {
  for (const c of [`forceload add ${file.arena.forceload.join(' ')}`, ...ARENA_COMMANDS]) await rconCommand(rcon, c);
  await rconSoft(rcon, 'kill @e[type=!player]');
  const commands = [
    `spawnpoint ${playerName} 10 201 -5`, 
    `tp ${playerName} 10.5 201 -5.5 0 0`,
    `effect clear ${playerName}`,
    `effect give ${playerName} minecraft:instant_health 1 10`,
    `clear ${playerName}`,
    `item replace entity ${playerName} weapon.mainhand with minecraft:iron_sword`,
    `item replace entity ${playerName} armor.head with ${scenario.helmet ?? 'minecraft:iron_helmet'}`,
    `item replace entity ${playerName} armor.chest with minecraft:iron_chestplate`,
    `item replace entity ${playerName} armor.legs with minecraft:iron_leggings`,
    `item replace entity ${playerName} armor.feet with minecraft:iron_boots`,
    `item replace entity ${playerName} weapon.offhand with ${scenario.offhand ?? 'minecraft:air'}`,
    `scoreboard players set ${playerName} pbcombat_deaths 0`,
  ];
  for (const c of commands) await rconCommand(rcon, c);
}

async function summonMobs(rcon: RconClient, scenario: CombatScenario): Promise<void> {
  for (const mob of scenario.mobs) {
    await rconCommand(rcon, `summon ${mob.type} ${mob.x} 201 ${mob.z} {Tags:["pbcombat"],PersistenceRequired:1b}`);
  }
}

async function hasTaggedMobs(rcon: RconClient): Promise<boolean> {
  const response = await rconCommand(rcon, 'execute if entity @e[tag=pbcombat]');
  return response.includes('Test passed');
}

async function getDeaths(rcon: RconClient, playerName: string): Promise<number> {
  const response = await rconSoft(rcon, `scoreboard players get ${playerName} pbcombat_deaths`);
  const match = response.match(/has (\d+) \[pbcombat_deaths\]/);
  return match ? Number(match[1]) : 0;
}

function summarizeState(state: WorldState | undefined): { x: number; y: number; z: number; yaw: number; tick: number } | null {
  if (state === undefined || !isConnected(state)) return null;
  const p = state.player;
  return { x: p.position.x, y: p.position.y, z: p.position.z, yaw: p.yaw, tick: p.tick };
}

interface CombatMetrics {
  time_ms: number; game_ticks: number; path_length_m: number; max_speed_mps: number;
  max_step_per_tick: number; lease_gap_samples: number; state_samples: number; input_count: number;
  attack_clicks: number; target_switches: number; health_lost: number; min_health: number;
  final_health: number; deaths: number; mobs_total: number;
}

interface CombatResult {
  id: string; title: string; run: number; passed: boolean; reason: string; error?: string;
  checks: Record<string, boolean>; metrics: CombatMetrics; start: ReturnType<typeof summarizeState>;
  end: ReturnType<typeof summarizeState>; mobs: MobSpawn[]; follower?: Partial<CombatFollowerOptions>;
}

function emptyMetrics(): CombatMetrics {
  return { time_ms: 0, game_ticks: 0, path_length_m: 0, max_speed_mps: 0, max_step_per_tick: 0, lease_gap_samples: 0, state_samples: 0, input_count: 0, attack_clicks: 0, target_switches: 0, health_lost: 0, min_health: 0, final_health: 0, deaths: 0, mobs_total: 0 };
}

async function runCombat(client: BodyClient, rcon: RconClient, playerName: string, file: CombatScenarioFile, scenario: CombatScenario, run: number, latencyMs = 0): Promise<CombatResult> {
  const metrics = emptyMetrics(); metrics.mobs_total = scenario.mobs.length;
  const checks: Record<string, boolean> = {};
  const maxTimeMs = scenario.maxTimeMs ?? file.defaults.maxTimeMs;
  const timeoutMs = scenario.timeoutMs ?? file.defaults.timeoutMs;
  let reason = 'timeout'; let errorMessage: string | undefined;
  let startState: WorldState | undefined; let endState: WorldState | undefined;
  let minHealth = 20; let finalHealth = 0; let deaths = 0; let startHealth = 20;
  let pathLength = 0; let maxSpeed = 0; let maxStep = 0; let leaseGapSamples = 0; let stateSamples = 0; let inputCount = 0; let attackClicks = 0; let targetSwitches = 0;
  let sentAnyInput = false; let lastTargetId: string | number | null = null;
  let measurementStartedAt = Date.now();

  try {
    await closeAnyScreen(client);
    await setupArena(rcon, playerName, file, scenario);
    await closeAnyScreen(client);
    startState = await waitForStart(client, file.arena.playerStart);
    if (!isConnected(startState)) throw new Error('Player disappeared before the combat trial');
    startHealth = startState.player.health; minHealth = startHealth;
    const followerOptions: Partial<CombatFollowerOptions> = { ...file.defaults.follower, ...(scenario.follower ?? {}) };
    const follower = new CombatFollower(followerOptions);
    await summonMobs(rcon, scenario);
    if (!(await hasTaggedMobs(rcon))) throw new Error('Summoned mobs were not found');
    measurementStartedAt = Date.now();
    const deadline = measurementStartedAt + timeoutMs;
    let lastRconCheck = 0; let previous = startState; let lastCheckpoint = Date.now();
    while (Date.now() < deadline) {
      const tickStarted = Date.now();
      const state = await client.state();
      if (!isConnected(state)) { reason = 'disconnected'; endState = state; break; }
      const p = state.player; stateSamples += 1; endState = state;
      if (sentAnyInput && state.input !== undefined && !state.input.active) leaseGapSamples += 1;
      const dx = p.position.x - previous.player!.position.x; const dz = p.position.z - previous.player!.position.z;
      const step = Math.hypot(dx, dz); pathLength += step;
      const tickDelta = p.tick - previous.player!.tick;
      if (tickDelta > 0) maxStep = Math.max(maxStep, step / tickDelta);
      maxSpeed = Math.max(maxSpeed, Math.hypot(p.velocity.x, p.velocity.z));
      minHealth = Math.min(minHealth, p.health); finalHealth = p.health;
      previous = state;
      if (p.health <= 0) { reason = 'died'; break; }

      const now = Date.now();
      const visibleHostiles = (state.senses?.entities ?? []).filter((entity) => entity.hostile === true);
      if (now - lastRconCheck >= 250 || visibleHostiles.length === 0) {
        lastRconCheck = now;
        deaths = await getDeaths(rcon, playerName);
        if (deaths > 0) { reason = 'died'; break; }
        if (!(await hasTaggedMobs(rcon))) { reason = 'victory'; break; }
      }

      if (latencyMs > 0) await sleep(latencyMs);
      const command = follower.next(state);
      if (command !== null) {
        try { await client.input(command); } catch (error) {
          if (error instanceof BodyHttpError && error.status === 409) reason = 'disconnected'; else { reason = 'error'; errorMessage = error instanceof Error ? error.message : String(error); }
          break;
        }
        sentAnyInput = true; inputCount += 1;
        if (command.keys.attack) attackClicks += 1;
        const nextTargetId = follower.targetId;
        if (nextTargetId !== lastTargetId) { if (nextTargetId !== null && lastTargetId !== null) targetSwitches += 1; lastTargetId = nextTargetId; }
      }
      const elapsed = Date.now() - tickStarted; if (elapsed < POLL_INTERVAL_MS) await sleep(POLL_INTERVAL_MS - elapsed);
    }

    if (reason === 'timeout') {
      deaths = await getDeaths(rcon, playerName);
      if (deaths > 0) reason = 'died'; else if (!(await hasTaggedMobs(rcon))) reason = 'victory';
    }
    if (reason === 'victory') { deaths = await getDeaths(rcon, playerName); if (deaths > 0 || minHealth <= 0) reason = 'died'; }
    if (endState !== undefined) finalHealth = endState.player?.health ?? finalHealth;
    metrics.time_ms = Date.now() - measurementStartedAt;
    metrics.game_ticks = endState?.player !== undefined && startState?.player !== undefined ? endState.player.tick - startState.player.tick : 0;
  } catch (error) {
    reason = 'error'; errorMessage = error instanceof Error ? error.message : String(error);
  }

  try { await client.stop(); } catch { /* keep metrics */ }
  await sleep(250);

  metrics.path_length_m = pathLength; metrics.max_speed_mps = maxSpeed; metrics.max_step_per_tick = maxStep; metrics.lease_gap_samples = leaseGapSamples;
  metrics.state_samples = stateSamples; metrics.input_count = inputCount; metrics.attack_clicks = attackClicks; metrics.target_switches = targetSwitches;
  metrics.health_lost = Math.max(0, startHealth - minHealth); metrics.min_health = minHealth; metrics.final_health = finalHealth; metrics.deaths = deaths;
  checks.victory = reason === 'victory';
  checks.survived = deaths === 0 && minHealth > 0 && finalHealth > 0;
  checks.within_time_target = metrics.time_ms <= maxTimeMs;
  checks.lease_continuous = leaseGapSamples === 0;
  checks.no_large_position_steps = maxStep <= MAX_STEP_PER_TICK;
  checks.no_superhuman_speed = maxSpeed <= MAX_PLAUSIBLE_SPEED_MPS;
  const passed = Object.values(checks).every(Boolean);
  return { id: scenario.id, title: scenario.title, run, passed, reason, ...(errorMessage ? { error: errorMessage } : {}), checks, metrics, start: summarizeState(startState), end: summarizeState(endState), mobs: scenario.mobs, follower: scenario.follower };
}

async function main(): Promise<void> {
  let options: CliOptions;
  try { options = parseCli(process.argv.slice(2)); } catch (error) { console.error(error instanceof Error ? error.message : String(error)); console.error(usage()); process.exitCode = 2; return; }
  if (options.help) { console.log(usage()); return; }
  const file = JSON.parse(await readFile(SCENARIO_FILE, 'utf8')) as CombatScenarioFile;
  const selected = options.scenarioIds.length > 0 ? file.scenarios.filter((s) => options.scenarioIds.includes(s.id)) : file.scenarios;
  if (options.list) { for (const s of selected) console.log(`${s.id}\t${s.title}`); return; }
  if (selected.length === 0) throw new Error('No matching combat scenarios');
  if (options.scenarioIds.length > 0) { const unknown = options.scenarioIds.filter((id) => !file.scenarios.some((s) => s.id === id)); if (unknown.length > 0) throw new Error(`Unknown scenario id(s): ${unknown.join(', ')}`); }

  const password = await resolveRconPassword(options);
  const client = new BodyClient({ baseUrl: options.url, ...(options.tokenFile ? { tokenFile: options.tokenFile } : {}) });
  const rcon = await RconClient.connect({ host: options.rconHost, port: options.rconPort, password });
  let exitCode = 0;
  try {
    let state = await client.waitForWorld({ timeoutMs: 15000 });
    const playerName = state.player!.name;
    await rconSoft(rcon, 'scoreboard objectives add pbcombat_deaths deathCount');
    console.log(`Playerbody Combat Benchmark v${COMBAT_BENCHMARK_VERSION} — player ${playerName}`);
    console.log(`Scenarios: ${selected.map((s) => s.id).join(', ')} (repeat ${options.repeat})`);
    const results: CombatResult[] = [];
    for (const scenario of selected) {
      for (let run = 1; run <= options.repeat; run += 1) {
        console.log(`\nRunning ${scenario.id} (run ${run}/${options.repeat}) — ${scenario.title}`);
        const result = await runCombat(client, rcon, playerName, file, scenario, run, options.latencyMs);
        results.push(result);
        const m = result.metrics;
        console.log(`  ${result.passed ? 'PASS' : 'FAIL'}  reason=${result.reason}  time=${(m.time_ms / 1000).toFixed(2)}s  hpLost=${m.health_lost.toFixed(1)}  attacks=${m.attack_clicks}  deaths=${m.deaths}  minHp=${m.min_health.toFixed(1)}`);
        if (result.error) console.log(`        error: ${result.error}`);
      }
    }
    const passed = results.filter((r) => r.passed).length;
    console.log(`\n${passed}/${results.length} combat trials passed the v0.1 combat gate.`);
    exitCode = passed === results.length ? 0 : 1;
    if (options.out) {
      const report = { benchmark: 'Playerbody Combat Benchmark', version: COMBAT_BENCHMARK_VERSION, generated_at: new Date().toISOString(), node: process.version, platform: process.platform, file_version: file.version, latency_ms: options.latencyMs, arena: file.arena, defaults: file.defaults, summary: { total: results.length, passed }, results };
      await mkdir(path.dirname(options.out), { recursive: true });
      await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', 'utf8');
      console.log(`Report written to ${options.out}`);
    }
  } finally {
    rcon.close();
  }
  if (exitCode !== 0) process.exitCode = exitCode;
}

await main();
