export interface ParkourPlatform {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface ParkourCourse {
  seed: number;
  platforms: ParkourPlatform[];
  waypoints: { x: number; z: number }[];
  gaps: number[];
}

const START_X = 10.5;
const START_Z = -3.5;
const START_PLATFORM: ParkourPlatform = { x1: 8, z1: -8, x2: 12, z2: 1 };
const PROBE_STEP = 0.05;
const MAX_GAP = 3.0;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inside(platform: ParkourPlatform, x: number, z: number): boolean {
  return x >= platform.x1 && x <= platform.x2 + 1 && z >= platform.z1 && z <= platform.z2 + 1;
}

/**
 * Approximate the controller's support scan along a center-to-center line and
 * return the gap width, or null when the line does not have a clean gap and landing.
 */
function lineGap(previous: ParkourPlatform, next: ParkourPlatform, from: { x: number; z: number }, to: { x: number; z: number }): number | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return null;
  const ux = dx / length;
  const uz = dz / length;
  const support = (d: number): boolean => {
    const x = from.x + ux * d;
    const z = from.z + uz * d;
    return inside(previous, x, z) || inside(next, x, z);
  };
  const sample = (index: number): number => Math.round(index * PROBE_STEP * 1_000_000) / 1_000_000;

  let edge: number | null = null;
  for (let i = 1; ; i += 1) {
    const d = sample(i);
    if (d > length + 1e-9) break;
    if (!support(d)) { edge = d; break; }
  }
  if (edge === null) return null;
  let landing: number | null = null;
  for (let i = Math.round(edge / PROBE_STEP) + 1; ; i += 1) {
    const d = sample(i);
    if (d > length + 1e-9) break;
    if (support(d)) { landing = d; break; }
  }
  if (landing === null) return null;
  return Math.round((landing - edge) * 1_000_000) / 1_000_000;
}

/**
 * Generate a deterministic chain of 4..5 platforms (start + 3..4) with 1..3 block gaps.
 * The generator validates each center-to-center jump line with the same support
 * idea as ParkourFollower, so every emitted course has a visible landing within
 * the controller's max gap.
 */
export function generateParkourCourse(seed: number): ParkourCourse {
  const rng = mulberry32(seed);
  const platforms: ParkourPlatform[] = [{ ...START_PLATFORM }];
  const waypoints: { x: number; z: number }[] = [];
  const gaps: number[] = [];
  let previous = platforms[0]!;
  let previousCenterX = START_X;
  let previousCenterZ = START_Z;
  const platformCount = 3 + Math.floor(rng() * 2);

  for (let index = 0; index < platformCount; index += 1) {
    let accepted: { platform: ParkourPlatform; centerX: number; centerZ: number; gap: number } | null = null;
    for (let attempt = 0; attempt < 200 && accepted === null; attempt += 1) {
      const gap = 1 + Math.floor(rng() * 3);
      const length = 5 + Math.floor(rng() * 3);
      const width = rng() < 0.55 ? 3 : 5;
      const shift = gap === 3 ? 0 : Math.floor(rng() * 5) - 2;
      const centerX = previousCenterX + shift;
      const x1 = Math.floor(centerX - width / 2);
      const x2 = x1 + width - 1;
      const z1 = previous.z2 + gap + 1;
      const z2 = z1 + length - 1;
      const centerZ = z1 + length / 2;
      if (x1 < -9 || x2 > 29 || z2 > 46) continue;
      const candidate: ParkourPlatform = { x1, z1, x2, z2 };
      const gapWidth = lineGap(previous, candidate, { x: previousCenterX, z: previousCenterZ }, { x: centerX, z: centerZ });
      if (gapWidth === null || gapWidth > MAX_GAP + 1e-9) continue;
      accepted = { platform: candidate, centerX, centerZ, gap };
    }
    if (accepted === null) {
      throw new Error(`could not generate parkour course for seed ${seed} at platform ${index}`);
    }
    platforms.push(accepted.platform);
    waypoints.push({ x: accepted.centerX, z: accepted.centerZ });
    gaps.push(accepted.gap);
    previous = accepted.platform;
    previousCenterX = accepted.centerX;
    previousCenterZ = accepted.centerZ;
  }

  return { seed, platforms, waypoints, gaps };
}
