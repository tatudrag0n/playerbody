import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { BodyClient, BodyHttpError, CombatFollower } from '../sdk/src/index.ts';
import type { CombatFollowerOptions } from '../sdk/src/index.ts';
import type { WorldState } from '../sdk/src/types.ts';
import { RconClient } from './rcon.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENARIO_FILE = path.join(HERE, 'pvp-scenarios.json');
const PVP_BENCHMARK_VERSION = '0.1.0';
const POLL_INTERVAL_MS = 50;
const RCON_ERROR = /^(Unknown or incomplete command|Incorrect argument|Expected |Invalid |Could not )/i;

interface PvpLoadout { mainhand: string; secondary: string; offhand: string; armor: string; helmet: string; chest: string; legs: string; feet: string; goldenApples: number; arrows: number; arrowItem: string; extraItems: { slot: number; item: string; count: number }[] }
interface PvpScenario { id: string; title: string; description?: string; agent: Partial<CombatFollowerOptions>; opponent: Partial<CombatFollowerOptions>; agentLoadout?: Partial<PvpLoadout>; opponentLoadout?: Partial<PvpLoadout> }
interface PvpScenarioFile { version: number; defaults: { timeoutMs: number; loadout: PvpLoadout }; scenarios: PvpScenario[] }
interface CliOptions {
  agentUrl: string; opponentUrl: string; tokenFile?: string; opponentTokenFile?: string;
  rounds: number; scenarioId: string | null; stageId: string | null; humanOpponent: boolean; scriptedOpponent: boolean; waitForHuman: boolean; readyTimeoutMs: number; out: string | null;
  rconHost: string; rconPort: number; rconPassword?: string; rconPasswordFile?: string; list: boolean; help: boolean;
}

function usage(): string {
  return [
    'Usage: node benchmarks/pvp.ts [options]',
    '',
    'Options:',
    '  --agent-url URL           BodyLink URL of the agent client. Default http://127.0.0.1:8734',
    '  --opponent-url URL        BodyLink URL of the opponent client. Default http://127.0.0.1:8735',
    '  --token-file PATH         Agent token file (default SDK discovery).',
    '  --opponent-token-file P   Opponent token file (default same as agent).',
    '  --scenario ID             PvP scenario. Default: first scenario.',
    '  --stage ID                Stage: iron_arena (default), pillars, blocks, open_sky.',
    '  --rounds N                Number of duels. Default 1.',
    '  --human-opponent          Do not control the opponent client; a human plays it.',
    '  --scripted-opponent       Required to control both clients with scripted policies.',
    '  --wait-for-human          In human mode, wait until the opponent moves or looks before starting.',
    '  --ready-timeout-ms N      Max wait for --wait-for-human. Default 300000.',
    '  --out PATH                Write JSON report.',
    '  --rcon-host HOST          RCON host. Default 127.0.0.1',
    '  --rcon-port PORT          RCON port. Default 25575',
    '  --rcon-password PW        RCON password (prefer file/env).',
    '  --rcon-password-file PATH RCON password file.',
    '  --list                    List scenarios.',
    '  --help, -h                Show this help.',
  ].join('\n');
}

function parseCli(argv: string[]): CliOptions {
  const options: CliOptions = { agentUrl: 'http://127.0.0.1:8734', opponentUrl: 'http://127.0.0.1:8735', rounds: 1, scenarioId: null, stageId: null, humanOpponent: false, scriptedOpponent: false, waitForHuman: false, readyTimeoutMs: 300000, out: null, rconHost: '127.0.0.1', rconPort: 25575, list: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const value = (): string => { if (i + 1 >= argv.length) throw new Error(`${arg} requires a value`); return argv[++i]!; };
    switch (arg) {
      case '--agent-url': options.agentUrl = value(); break;
      case '--opponent-url': options.opponentUrl = value(); break;
      case '--token-file': options.tokenFile = value(); break;
      case '--opponent-token-file': options.opponentTokenFile = value(); break;
      case '--scenario': options.scenarioId = value(); break;
      case '--stage': options.stageId = value(); break;
      case '--rounds': { const n = Number(value()); if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error('--rounds must be an integer from 1 to 20'); options.rounds = n; break; }
      case '--human-opponent': options.humanOpponent = true; break;
      case '--scripted-opponent': options.scriptedOpponent = true; break;
      case '--wait-for-human': options.waitForHuman = true; break;
      case '--ready-timeout-ms': { const n = Number(value()); if (!Number.isInteger(n) || n < 1000 || n > 3600000) throw new Error('--ready-timeout-ms must be an integer from 1000 to 3600000'); options.readyTimeoutMs = n; break; }
      case '--out': options.out = value(); break;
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

function isConnected(state: WorldState): state is WorldState & { player: NonNullable<WorldState['player']> } { return state.connected && state.player !== undefined; }

async function closeAnyScreen(client: BodyClient, timeoutMs = 2000): Promise<void> {
  let state = await client.state();
  if (!state.screen_open) return;
  await client.input({ seq: 0, lease_ms: 250, keys: {}, close_screen: true });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { state = await client.state(); if (!state.screen_open) return; await sleep(50); }
  throw new Error(`A client screen stayed open: ${state.screen_type ?? 'unknown'}`);
}

interface PvpStage {
  id: string; title: string; commands: string[];
  agentStart: [number, number, number, number, number]; opponentStart: [number, number, number, number, number];
  agentSpawn: string; opponentSpawn: string;
}

const PVP_COMMON_COMMANDS = [
  'difficulty normal', 'time set day', 'weather clear',
  'gamerule pvp true', 'gamerule spawn_mobs false', 'gamerule spawn_monsters false', 'gamerule spawn_patrols false',
  'gamerule advance_time false', 'gamerule advance_weather false', 'gamerule mob_griefing false',
  'gamerule keep_inventory true', 'gamerule immediate_respawn true',
];
const PVP_IRON_BUILD = [
  'fill -4 201 -14 24 205 14 minecraft:air',
  'fill -3 200 -13 23 200 13 minecraft:stone',
  'fill -3 201 -13 23 204 -13 minecraft:stone',
  'fill -3 201 13 23 204 13 minecraft:stone',
  'fill -3 201 -13 -3 204 13 minecraft:stone',
  'fill 23 201 -13 23 204 13 minecraft:stone',
  'fill -3 205 -13 23 205 13 minecraft:stone',
  'fill -2 204 -12 22 204 12 minecraft:light[level=15]',
];
const PVP_STAGES: Record<string, PvpStage> = {
  iron_arena: { id: 'iron_arena', title: 'Closed iron arena', commands: [...PVP_COMMON_COMMANDS, ...PVP_IRON_BUILD], agentStart: [10.5, 201, -6.5, 0, 0], opponentStart: [10.5, 201, 6.5, 180, 0], agentSpawn: '10 201 -6', opponentSpawn: '10 201 6' },
  pillars: { id: 'pillars', title: 'Four-pillar cover arena', commands: [...PVP_COMMON_COMMANDS, ...PVP_IRON_BUILD, 'fill 4 201 -4 4 203 -4 minecraft:stone', 'fill 16 201 -4 16 203 -4 minecraft:stone', 'fill 4 201 4 4 203 4 minecraft:stone', 'fill 16 201 4 16 203 4 minecraft:stone'], agentStart: [10.5, 201, -6.5, 0, 0], opponentStart: [10.5, 201, 6.5, 180, 0], agentSpawn: '10 201 -6', opponentSpawn: '10 201 6' },
  blocks: { id: 'blocks', title: 'Central wall and scattered block cover', commands: [...PVP_COMMON_COMMANDS, ...PVP_IRON_BUILD, 'fill 8 201 0 12 202 0 minecraft:stone', 'fill 5 201 -3 5 201 -3 minecraft:stone', 'fill 15 201 -3 15 201 -3 minecraft:stone', 'fill 5 201 3 5 201 3 minecraft:stone', 'fill 15 201 3 15 201 3 minecraft:stone'], agentStart: [10.5, 201, -6.5, 0, 0], opponentStart: [10.5, 201, 6.5, 180, 0], agentSpawn: '10 201 -6', opponentSpawn: '10 201 6' },
  open_sky: { id: 'open_sky', title: 'Open-roof iron arena', commands: [...PVP_COMMON_COMMANDS, 'fill -4 201 -14 24 205 14 minecraft:air', 'fill -3 200 -13 23 200 13 minecraft:stone', 'fill -3 201 -13 23 204 -13 minecraft:stone', 'fill -3 201 13 23 204 13 minecraft:stone', 'fill -3 201 -13 -3 204 13 minecraft:stone', 'fill 23 201 -13 23 204 13 minecraft:stone'], agentStart: [10.5, 201, -6.5, 0, 0], opponentStart: [10.5, 201, 6.5, 180, 0], agentSpawn: '10 201 -6', opponentSpawn: '10 201 6' },
};

async function setupRound(rcon: RconClient, agentName: string, opponentName: string, scenario: PvpScenario, file: PvpScenarioFile, stage: PvpStage): Promise<void> {
  for (const c of [`forceload add -16 -16 47 63`, ...stage.commands]) await rconCommand(rcon, c);
  await rconSoft(rcon, 'kill @e[type=!player]');
  const players = [
    { name: agentName, start: stage.agentStart, spawn: stage.agentSpawn, loadout: { ...file.defaults.loadout, ...(scenario.agentLoadout ?? {}) } },
    { name: opponentName, start: stage.opponentStart, spawn: stage.opponentSpawn, loadout: { ...file.defaults.loadout, ...(scenario.opponentLoadout ?? {}) } },
  ];
  for (const p of players) {
    const loadout = p.loadout;
    for (const c of [
      `spawnpoint ${p.name} ${p.spawn}`,
      `tp ${p.name} ${p.start.join(' ')}`,
      `effect clear ${p.name}`,
      `effect give ${p.name} minecraft:saturation 1 20`,
      `effect give ${p.name} minecraft:instant_health 1 10`,
      `clear ${p.name}`,
      `item replace entity ${p.name} hotbar.0 with ${loadout.mainhand}`,
      `item replace entity ${p.name} hotbar.1 with ${loadout.secondary}`,
      `item replace entity ${p.name} weapon.offhand with ${loadout.offhand}`,
      `item replace entity ${p.name} armor.head with ${loadout.helmet}`,
      `item replace entity ${p.name} armor.chest with ${loadout.chest}`,
      `item replace entity ${p.name} armor.legs with ${loadout.legs}`,
      `item replace entity ${p.name} armor.feet with ${loadout.feet}`,
      ...(loadout.goldenApples > 0 ? [`item replace entity ${p.name} hotbar.2 with minecraft:golden_apple ${loadout.goldenApples}`] : []),
      ...(loadout.arrows > 0 ? [`item replace entity ${p.name} hotbar.3 with ${loadout.arrowItem} ${loadout.arrows}`] : []),
      ...(loadout.extraItems ?? []).map((item) => `item replace entity ${p.name} hotbar.${item.slot} with ${item.item} ${item.count}`),
      `scoreboard players set ${p.name} pbpvp_deaths 0`,
    ]) await rconCommand(rcon, c);
  }
}

async function waitForStart(client: BodyClient, name: string, start: number[], lenient = false): Promise<WorldState> {
  const [sx, sy, sz] = start; const deadline = Date.now() + 6000; let last: WorldState | undefined; let stable = 0;
  while (Date.now() < deadline) {
    const state = await client.state(); last = state;
    if (isConnected(state)) {
      const p = state.player; const distance = Math.hypot(p.position.x - sx!, p.position.z - sz!); const speed = Math.hypot(p.velocity.x, p.velocity.z);
      if (lenient) {
        if (distance < 8 && Math.abs(p.position.y - sy!) < 3) return state;
      } else if (distance < 0.4 && Math.abs(p.position.y - sy!) < 0.4 && p.on_ground && speed < 0.1) { stable += 1; if (stable >= 2) return state; } else { stable = 0; }
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`${name} did not settle at the PvP start; last position was ${JSON.stringify(last?.player?.position)}`);
}

async function getDeaths(rcon: RconClient, name: string): Promise<number> {
  const response = await rconSoft(rcon, `scoreboard players get ${name} pbpvp_deaths`);
  const match = response.match(/has (\d+) \[pbpvp_deaths\]/);
  return match ? Number(match[1]) : 0;
}

function summarize(state: WorldState | undefined): { x: number; y: number; z: number; yaw: number; tick: number } | null {
  if (state === undefined || !isConnected(state)) return null;
  const p = state.player; return { x: p.position.x, y: p.position.y, z: p.position.z, yaw: p.yaw, tick: p.tick };
}

interface SideMetrics { health: number; minHealth: number; healthLost: number; deaths: number; attacks: number | null; criticalAttacks?: number; targetSwitches: number | null; pathLength: number; maxSpeed: number; maxStep: number; leaseGaps: number }
interface PvpResult { round: number; scenario: string; stage: string; winner: string; passed: boolean; duration_ms: number; error?: string; agent: SideMetrics; opponent: SideMetrics; agentName: string; opponentName: string; humanOpponent: boolean }

function emptySide(): SideMetrics { return { health: 0, minHealth: 20, healthLost: 0, deaths: 0, attacks: 0, targetSwitches: 0, pathLength: 0, maxSpeed: 0, maxStep: 0, leaseGaps: 0 }; }

async function runRound(agent: BodyClient, opponent: BodyClient, rcon: RconClient, agentName: string, opponentName: string, scenario: PvpScenario, file: PvpScenarioFile, stage: PvpStage, round: number, humanOpponent: boolean, waitForHuman: boolean, readyTimeoutMs: number): Promise<PvpResult> {
  const a = emptySide(); const o = emptySide();
  if (humanOpponent) { o.attacks = null; o.targetSwitches = null; }
  let agentDeaths = 0; let opponentDeaths = 0; let reason = 'timeout'; let errorMessage: string | undefined;
  let duration = Date.now();
  const agentFollower = new CombatFollower({ ...scenario.agent, targetPlayers: true });
  const opponentFollower = humanOpponent ? null : new CombatFollower({ ...scenario.opponent, targetPlayers: true });
  let agentPrev: WorldState | undefined; let opponentPrev: WorldState | undefined;
  let agentSent = false; let opponentSent = false; let agentTarget: string | number | null = null; let opponentTarget: string | number | null = null;
  let agentAttacks = 0; let opponentAttacks = 0; let agentSwitches = 0; let opponentSwitches = 0; let agentCriticalAttacks = 0;

  try {
    await Promise.all([closeAnyScreen(agent), closeAnyScreen(opponent)]);
    await setupRound(rcon, agentName, opponentName, scenario, file, stage);
    await Promise.all([closeAnyScreen(agent), closeAnyScreen(opponent)]);
    await Promise.all([
      agent.input({ seq: 0, lease_ms: 250, keys: {}, select_slot: 0 }),
      opponent.input({ seq: 0, lease_ms: 250, keys: {}, select_slot: 0 }),
    ]);
    await sleep(150);
    let [agentStart, opponentStart] = await Promise.all([
      waitForStart(agent, agentName, stage.agentStart),
      waitForStart(opponent, opponentName, stage.opponentStart, humanOpponent),
    ]);
    for (let attempt = 0; attempt < 5 && (agentStart.player!.health < 19.5 || opponentStart.player!.health < 19.5); attempt += 1) {
      console.log(`  start health low (${agentStart.player!.health.toFixed(1)} / ${opponentStart.player!.health.toFixed(1)}); healing before start...`);
      await rconCommand(rcon, `effect give ${agentName} minecraft:instant_health 1 10`);
      await rconCommand(rcon, `effect give ${opponentName} minecraft:instant_health 1 10`);
      await sleep(300);
      [agentStart, opponentStart] = await Promise.all([agent.state(), opponent.state()]);
    }
    console.log(`  start health: ${agentName} ${agentStart.player!.health.toFixed(1)}, ${opponentName} ${opponentStart.player!.health.toFixed(1)}`);
    if (agentStart.player!.health < 19.5 || opponentStart.player!.health < 19.5) throw new Error('players are not at full health at start');
    agentPrev = agentStart; opponentPrev = opponentStart;
    a.minHealth = agentStart.player!.health; o.minHealth = opponentStart.player!.health;
    if (humanOpponent) {
      if (waitForHuman) {
        console.log('  Waiting for PvPOpponent to move or look...');
        const readyDeadline = Date.now() + readyTimeoutMs;
        let ready = false;
        while (Date.now() < readyDeadline) {
          const os = await opponent.state();
          if (!isConnected(os)) { reason = 'disconnected'; break; }
          const p = os.player;
          const start = opponentStart.player!;
          const moved = Math.hypot(p.position.x - start.position.x, p.position.z - start.position.z) > 0.3 || Math.abs(p.position.y - start.position.y) > 0.3;
          const looked = Math.abs(p.yaw - start.yaw) > 5 || Math.abs(p.pitch - start.pitch) > 5;
          if (moved || looked) { ready = true; break; }
          await sleep(100);
        }
        if (!ready) throw new Error('human did not move or look before the ready timeout');
        console.log('  PvPOpponent activity detected; fight starts in 2.5 s.');
      }
      await sleep(2500);
    }
    duration = Date.now();
    const deadline = duration + file.defaults.timeoutMs;
    let lastRconCheck = 0;
    while (Date.now() < deadline) {
      const tickStarted = Date.now();
      const [as, os] = await Promise.all([agent.state(), opponent.state()]);
      if (!isConnected(as) || !isConnected(os)) { reason = 'disconnected'; break; }
      const ap = as.player; const op = os.player;
      a.health = ap.health; o.health = op.health;
      a.minHealth = Math.min(a.minHealth, ap.health); o.minHealth = Math.min(o.minHealth, op.health);
      if (agentSent && as.input !== undefined && !as.input.active) a.leaseGaps += 1;
      if (opponentSent && os.input !== undefined && !os.input.active) o.leaseGaps += 1;
      if (agentPrev !== undefined) { const dx = ap.position.x - agentPrev.player!.position.x; const dz = ap.position.z - agentPrev.player!.position.z; const step = Math.hypot(dx, dz); a.pathLength += step; const td = ap.tick - agentPrev.player!.tick; if (td > 0) a.maxStep = Math.max(a.maxStep, step / td); a.maxSpeed = Math.max(a.maxSpeed, Math.hypot(ap.velocity.x, ap.velocity.z)); }
      if (opponentPrev !== undefined) { const dx = op.position.x - opponentPrev.player!.position.x; const dz = op.position.z - opponentPrev.player!.position.z; const step = Math.hypot(dx, dz); o.pathLength += step; const td = op.tick - opponentPrev.player!.tick; if (td > 0) o.maxStep = Math.max(o.maxStep, step / td); o.maxSpeed = Math.max(o.maxSpeed, Math.hypot(op.velocity.x, op.velocity.z)); }
      agentPrev = as; opponentPrev = os;
      if (ap.health <= 0 || op.health <= 0) {
        if (ap.health <= 0 && op.health <= 0) reason = 'draw';
        else if (ap.health <= 0) reason = 'opponent';
        else reason = 'agent';
        break;
      }
      const now = Date.now();
      if (now - lastRconCheck >= 250) {
        lastRconCheck = now;
        agentDeaths = await getDeaths(rcon, agentName); opponentDeaths = await getDeaths(rcon, opponentName);
        if (agentDeaths > 0 || opponentDeaths > 0) {
          if (agentDeaths > 0 && opponentDeaths > 0) reason = 'draw';
          else if (agentDeaths > 0) reason = 'opponent';
          else reason = 'agent';
          break;
        }
      }
      const ac = agentFollower.next(as);
      if (ac !== null) { try { await agent.input(ac); } catch (error) { if (error instanceof BodyHttpError && error.status === 409) reason = 'disconnected'; else { reason = 'error'; errorMessage = error instanceof Error ? error.message : String(error); } break; } agentSent = true; if (ac.keys.attack) { agentAttacks++; if (!as.player!.on_ground && as.player!.velocity.y < 0) agentCriticalAttacks++; } const t = agentFollower.targetId; if (t !== agentTarget) { if (t !== null && agentTarget !== null) agentSwitches++; agentTarget = t; } }
      if (opponentFollower !== null) {
        const oc = opponentFollower.next(os);
        if (oc !== null) { try { await opponent.input(oc); } catch (error) { if (error instanceof BodyHttpError && error.status === 409) reason = 'disconnected'; else { reason = 'error'; errorMessage = error instanceof Error ? error.message : String(error); } break; } opponentSent = true; if (oc.keys.attack) opponentAttacks++; const t = opponentFollower.targetId; if (t !== opponentTarget) { if (t !== null && opponentTarget !== null) opponentSwitches++; opponentTarget = t; } }
      }
      const elapsed = Date.now() - tickStarted; if (elapsed < POLL_INTERVAL_MS) await sleep(POLL_INTERVAL_MS - elapsed);
    }
    agentDeaths = Math.max(agentDeaths, await getDeaths(rcon, agentName));
    opponentDeaths = Math.max(opponentDeaths, await getDeaths(rcon, opponentName));
    if (agentDeaths > 0 || opponentDeaths > 0) {
      if (agentDeaths > 0 && opponentDeaths > 0) reason = 'draw';
      else if (agentDeaths > 0) reason = 'opponent';
      else reason = 'agent';
    } else if (reason === 'timeout') { reason = 'timeout'; }
    a.deaths = agentDeaths; o.deaths = opponentDeaths;
    a.attacks = agentAttacks; a.criticalAttacks = agentCriticalAttacks; o.attacks = humanOpponent ? null : opponentAttacks;
    a.targetSwitches = agentSwitches; o.targetSwitches = humanOpponent ? null : opponentSwitches;
    a.healthLost = Math.max(0, 20 - a.minHealth); o.healthLost = Math.max(0, 20 - o.minHealth);
  } catch (error) { reason = 'error'; errorMessage = error instanceof Error ? error.message : String(error); }
  try { await Promise.all([agent.stop(), opponent.stop()]); } catch { /* keep metrics */ }
  await sleep(250);
  return { round, scenario: scenario.id, stage: stage.id, winner: reason, passed: reason === 'agent', duration_ms: Date.now() - duration, ...(errorMessage ? { error: errorMessage } : {}), agent: a, opponent: o, agentName, opponentName, humanOpponent };
}

async function main(): Promise<void> {
  let options: CliOptions;
  try { options = parseCli(process.argv.slice(2)); } catch (error) { console.error(error instanceof Error ? error.message : String(error)); console.error(usage()); process.exitCode = 2; return; }
  if (options.help) { console.log(usage()); return; }
  const file = JSON.parse(await readFile(SCENARIO_FILE, 'utf8')) as PvpScenarioFile;
  if (options.list) { for (const s of file.scenarios) console.log(`${s.id}\t${s.title}`); return; }
  if (!options.humanOpponent && !options.scriptedOpponent) { throw new Error('Refusing to control the opponent client: use --human-opponent for a human, or --scripted-opponent when you own both clients.'); }
  if (options.humanOpponent && options.scriptedOpponent) { throw new Error('Use either --human-opponent or --scripted-opponent, not both.'); }
  const scenario = options.scenarioId === null ? file.scenarios[0] : file.scenarios.find((s) => s.id === options.scenarioId);
  if (!scenario) throw new Error(`Unknown scenario: ${options.scenarioId}`);
  const stageId = options.stageId ?? 'iron_arena';
  const stage = PVP_STAGES[stageId];
  if (!stage) throw new Error(`Unknown stage: ${stageId}. Known: ${Object.keys(PVP_STAGES).join(', ')}`);
  const agentTokenFile = options.tokenFile;
  const opponentTokenFile = options.opponentTokenFile ?? options.tokenFile;
  const agent = new BodyClient({ baseUrl: options.agentUrl, ...(agentTokenFile ? { tokenFile: agentTokenFile } : {}) });
  const opponent = new BodyClient({ baseUrl: options.opponentUrl, ...(opponentTokenFile ? { tokenFile: opponentTokenFile } : {}) });
  const rcon = await RconClient.connect({ host: options.rconHost, port: options.rconPort, password: await resolveRconPassword(options) });
  let exitCode = 0;
  try {
    const [agentWorld, opponentWorld] = await Promise.all([agent.waitForWorld({ timeoutMs: 15000 }), opponent.waitForWorld({ timeoutMs: 15000 })]);
    const agentName = agentWorld.player!.name; const opponentName = opponentWorld.player!.name;
    await rconSoft(rcon, 'scoreboard objectives add pbpvp_deaths deathCount');
    console.log(`Playerbody PvP Benchmark v${PVP_BENCHMARK_VERSION} — ${agentName} vs ${opponentName} (${scenario.id}, stage ${stage.id})`);
    const results: PvpResult[] = [];
    for (let round = 1; round <= options.rounds; round += 1) {
      console.log(`\nRound ${round}/${options.rounds} — ${scenario.title} on ${stage.title}${options.humanOpponent ? ' (human opponent)' : ''}`);
      const result = await runRound(agent, opponent, rcon, agentName, opponentName, scenario, file, stage, round, options.humanOpponent, options.waitForHuman, options.readyTimeoutMs);
      results.push(result);
      console.log(`  winner=${result.winner}  time=${(result.duration_ms / 1000).toFixed(2)}s  agentHP=${result.agent.health.toFixed(1)}  opponentHP=${result.opponent.health.toFixed(1)}  agentAttacks=${result.agent.attacks}  agentCriticals=${result.agent.criticalAttacks}  opponentAttacks=${result.opponent.attacks}`);
      if (result.error) console.log(`  error: ${result.error}`);
    }
    const agentWins = results.filter((r) => r.winner === 'agent').length; const opponentWins = results.filter((r) => r.winner === 'opponent').length;
    console.log(`\nAgent wins ${agentWins}/${results.length}; opponent wins ${opponentWins}/${results.length}.`);
    exitCode = agentWins === results.length ? 0 : 1;
    if (options.out) {
      const report = { benchmark: 'Playerbody PvP Benchmark', version: PVP_BENCHMARK_VERSION, generated_at: new Date().toISOString(), node: process.version, platform: process.platform, scenario: scenario.id, stage: stage.id, human_opponent: options.humanOpponent, agentName, opponentName, summary: { total: results.length, agentWins, opponentWins }, results };
      await mkdir(path.dirname(options.out), { recursive: true });
      await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', 'utf8');
      console.log(`Report written to ${options.out}`);
    }
  } finally { rcon.close(); }
  if (exitCode !== 0) process.exitCode = exitCode;
}

await main();
