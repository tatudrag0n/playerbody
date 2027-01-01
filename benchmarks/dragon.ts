import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { BodyClient, CombatFollower, WaypointFollower } from '../sdk/src/index.ts';
import { RconClient } from './rcon.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOKEN_FILE = path.join(HERE, '..', 'run', 'config', 'playerbody.token');
const RCON_FILE = path.join(HERE, '..', '..', '.tools', 'playerbody-testserver-rcon.txt');
const POLL_MS = 50;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1]! : fallback;
}

const agentUrl = arg('--agent-url', 'http://127.0.0.1:8734');
const outFile = arg('--out', path.join(HERE, 'results', 'dragon-fight.json'));
const timeoutMs = Number(arg('--timeout-ms', '600000'));
const tokenFile = arg('--token-file', TOKEN_FILE);
const rconPasswordFile = arg('--rcon-password-file', RCON_FILE);
const rconPort = Number(arg('--rcon-port', '25575'));
const bowSpeed = Number(arg('--bow-speed', '3'));
const bowLeadFactor = Number(arg('--lead-factor', '1'));
const bowGravity = Number(arg('--bow-gravity', '0.05'));
const recenterDistance = Number(arg('--recenter-distance', '20'));
const bowMinDistance = Number(arg('--bow-min-distance', '10'));
const waypointTimeoutMs = Number(arg('--waypoint-timeout-ms', '15000'));
const rconPassword = (await readFile(rconPasswordFile, 'utf8')).trim();
const rcon = await RconClient.connect({ host: '127.0.0.1', port: rconPort, password: rconPassword });
const agent = new BodyClient({ baseUrl: agentUrl, tokenFile });

async function dragonExists(): Promise<boolean> {
  const res = await rcon.command('execute in minecraft:the_end if entity @e[type=minecraft:ender_dragon]');
  return /Test passed/i.test(res);
}

async function dragonHealth(): Promise<number | null> {
  const res = await rcon.command('execute in minecraft:the_end run execute as @e[type=minecraft:ender_dragon] if data entity @s Health run data get entity @s Health');
  const m = res.match(/([\d.]+)f/);
  return m ? Number(m[1]) : null;
}

async function dragonPositions(): Promise<{ x: number; y: number; z: number }[]> {
  const res = await rcon.command('execute in minecraft:the_end run execute as @e[type=minecraft:ender_dragon] if data entity @s Health run data get entity @s Pos');
  const result: { x: number; y: number; z: number }[] = [];
  const re = /\[(-?[\d.]+)d, (-?[\d.]+)d, (-?[\d.]+)d\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(res)) !== null) result.push({ x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) });
  return result;
}

async function crystalPositions(): Promise<{ x: number; y: number; z: number }[]> {
  const res = await rcon.command('execute in minecraft:the_end run execute as @e[type=minecraft:end_crystal] run data get entity @s Pos');
  const result: { x: number; y: number; z: number }[] = [];
  const re = /\[(-?[\d.]+)d, (-?[\d.]+)d, (-?[\d.]+)d\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(res)) !== null) result.push({ x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) });
  return result;
}

const startDragon = await dragonExists();
if (!startDragon) throw new Error('No Ender Dragon is present in minecraft:the_end');
const startCrystals = await crystalPositions();
console.log(`Dragon fight start: dragon present, ${startCrystals.length} crystals`);

const fighter = new CombatFollower({
  targetTypes: ['minecraft:ender_dragon'],
  targetPassiveTypes: ['minecraft:end_crystal'],
  targetPriority: ['minecraft:end_crystal'],
  maxTargetDistance: 128,
  bowSlot: 0, weaponSlot: 1, bowMinDistance,
  bowDrawMs: 1000, bowCooldownMs: 500, bowArrowSpeed: bowSpeed, bowGravity, bowLeadFactor,
  strafe: false, shield: false, criticalHits: false, creeperEvasion: false,
  healBelow: 10, healItem: 'minecraft:golden_apple', healDurationMs: 1800, healRetreat: true,
});

const visited = new Set<string>();
const visitedDragon = new Set<string>();
const waypointBox: { current: WaypointFollower | null } = { current: null };
const centerWaypointBox: { current: WaypointFollower | null } = { current: null };
const breathWaypointBox: { current: WaypointFollower | null } = { current: null };
let waypointStartedAt = 0;
const CENTER_X = 0.5; const CENTER_Z = 0.5;
let waypointKey: string | null = null;
let lastCheck = 0; let lastLog = 0; let lastCrystalCount = startCrystals.length;
let lastState: Awaited<ReturnType<BodyClient['state']>> | undefined;
let victory = false; let reason = 'timeout'; let error: string | undefined;
let crystalTargets = 0; let dragonTargets = 0; let heals = 0; let lastHealth = 20;
const started = Date.now();
let nextCrystalPositions = startCrystals;
let currentDragonHealth: number | null = null;

function pickWaypoint(crystals: { x: number; z: number }[]): boolean {
  for (const radius of [0.6, 0.8, 1.0, 0.4]) {
    for (const c of crystals) {
      const x = Math.round(c.x * radius * 100) / 100;
      const z = Math.round(c.z * radius * 100) / 100;
      const key = `${x},${z}`;
      if (visited.has(key)) continue;
      visited.add(key);
      waypointBox.current = new WaypointFollower({ x, z, stopRadius: 1.5, sprint: true, leaseMs: 250 });
      waypointKey = key; waypointStartedAt = Date.now();
      console.log(`move to vantage ${key} (r=${radius})`);
      return true;
    }
  }
  return false;
}

function pickDragonWaypoint(positions: { x: number; z: number }[]): boolean {
  for (const radius of [0.5, 0.8, 0.3, 1.0]) {
    for (const p of positions) {
      const x = Math.round(p.x * radius * 100) / 100;
      const z = Math.round(p.z * radius * 100) / 100;
      const key = `${x},${z}`;
      if (visitedDragon.has(key)) continue;
      visitedDragon.add(key);
      waypointBox.current = new WaypointFollower({ x, z, stopRadius: 1.5, sprint: true, leaseMs: 250 });
      console.log(`move toward dragon vantage ${key} (r=${radius})`);
      return true;
    }
  }
  return false;
}

try {
  while (Date.now() - started < timeoutMs) {
    const state = await agent.state(); lastState = state;
    if (!state.connected || !state.player) { reason = 'disconnected'; break; }
    if (state.player.health <= 0) { reason = 'agent_died'; break; }
    const visible = state.senses?.entities ?? [];
    const crystals = visible.filter((e) => e.type === 'minecraft:end_crystal');
    const dragon = visible.find((e) => e.type === 'minecraft:ender_dragon' && e.hostile);
    const now = Date.now();
    if (now - lastCheck >= 1000) {
      lastCheck = now;
      nextCrystalPositions = await crystalPositions();
      const present = await dragonExists();
      if (lastCrystalCount !== nextCrystalPositions.length) console.log(`crystals: ${lastCrystalCount} -> ${nextCrystalPositions.length}`);
      lastCrystalCount = nextCrystalPositions.length;
      currentDragonHealth = await dragonHealth();
      if (!present) { victory = true; reason = 'dragon_killed'; break; }
    }
    const clouds = visible.filter((e) => /area_effect_cloud|dragon_breath/i.test(e.type));
    let nearCloud = null;
    for (const c of clouds) if (c.distance <= 8 && (nearCloud === null || c.distance < nearCloud.distance)) nearCloud = c;
    if (now - lastLog >= 1000) {
      lastLog = now;
      console.log(`t=${((now-started)/1000).toFixed(1)}s hp=${state.player.health.toFixed(1)} crystals=${lastCrystalCount} visible=${crystals.length} dragon=${dragon ? dragon.distance.toFixed(0) : '-'} dhp=${currentDragonHealth ?? '-'} target=${fighter.targetId ?? '-'} clouds=${clouds.length}`);
    }
    if (state.player.health < 10 && lastHealth >= 10) heals++;
    lastHealth = state.player.health;
    let command = null;
    const centerDistance = Math.hypot(state.player.position.x - CENTER_X, state.player.position.z - CENTER_Z);
    if (state.player.health < 10) {
      command = fighter.next(state);
    } else if (nearCloud !== null) {
      const dxCloud = state.player.position.x - nearCloud.x; const dzCloud = state.player.position.z - nearCloud.z;
      let awayX = dxCloud; let awayZ = dzCloud; let awayLen = Math.hypot(awayX, awayZ);
      if (awayLen < 0.01) { awayX = -Math.sin(state.player.yaw * Math.PI / 180); awayZ = Math.cos(state.player.yaw * Math.PI / 180); awayLen = 1; }
      const bx = Math.max(-55, Math.min(55, state.player.position.x + awayX / awayLen * 10));
      const bz = Math.max(-55, Math.min(55, state.player.position.z + awayZ / awayLen * 10));
      if (breathWaypointBox.current === null || breathWaypointBox.current.isAtTarget(state)) {
        breathWaypointBox.current = new WaypointFollower({ x: bx, z: bz, stopRadius: 1.5, sprint: true, leaseMs: 250 });
        console.log(`flee dragon breath at ${nearCloud.x.toFixed(1)},${nearCloud.z.toFixed(1)} -> ${bx.toFixed(1)},${bz.toFixed(1)}`);
      }
      command = breathWaypointBox.current.next(state);
    } else {
      breathWaypointBox.current = null;
      if (lastCrystalCount === 0 && centerDistance > recenterDistance && (dragon === undefined || dragon.distance > bowMinDistance)) {
      if (centerWaypointBox.current === null) {
        centerWaypointBox.current = new WaypointFollower({ x: CENTER_X, z: CENTER_Z, stopRadius: 1.5, sprint: true, leaseMs: 250 });
        console.log(`recenter from distance ${centerDistance.toFixed(1)}`);
      }
      if (centerWaypointBox.current.isAtTarget(state)) { centerWaypointBox.current = null; command = fighter.next(state); }
      else command = centerWaypointBox.current.next(state);
    } else if (lastCrystalCount > 0 && crystals.length === 0) {
      centerWaypointBox.current = null;
      if (waypointBox.current !== null && now - waypointStartedAt > waypointTimeoutMs) {
        console.log(`waypoint timeout ${waypointKey ?? ''}`);
        waypointBox.current = null;
      }
      if (waypointBox.current === null || waypointBox.current.isAtTarget(state)) {
        if (!pickWaypoint(nextCrystalPositions)) { visited.clear(); if (!pickWaypoint(nextCrystalPositions)) { command = fighter.next(state); } }
      }
      if (command === null && waypointBox.current !== null) command = waypointBox.current.next(state);
      } else {
        centerWaypointBox.current = null;
        command = fighter.next(state);
      }
    }
    if (command !== null) {
      if (command.keys.attack) { if (fighter.targetId !== null) { const t = visible.find((e) => e.id === fighter.targetId); if (t?.type === 'minecraft:end_crystal') crystalTargets++; else if (t?.type === 'minecraft:ender_dragon') dragonTargets++; } }
      await agent.input(command);
    }
    await sleep(POLL_MS);
  }
} catch (e) { reason = 'error'; error = e instanceof Error ? e.message : String(e); }
finally { try { await agent.stop(); } catch {} try { rcon.close(); } catch {} }

const endCrystals = await (async () => { try { return (await crystalPositions()).length; } catch { return -1; } })();
const report = {
  benchmark: 'Playerbody Ender Dragon Fight',
  generated_at: new Date().toISOString(),
  victory, reason, error,
  duration_ms: Date.now() - started,
  start_crystals: startCrystals.length, end_crystals: endCrystals,
  start_dragon: startDragon,
  health: lastState?.player?.health ?? null,
  crystal_attack_clicks: crystalTargets,
  dragon_attack_clicks: dragonTargets,
  heal_episodes: heals,
  waypoints_visited: visited.size,
};
await mkdir(path.dirname(outFile), { recursive: true });
await writeFile(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
console.log(`Report written to ${outFile}`);
if (!victory) process.exitCode = 1;
