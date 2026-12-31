import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import {
  minecraftTokenPath,
  resolveToken,
  resolveTokenWithSource,
  TokenResolutionError,
} from '../src/token.ts';

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'playerbody-sdk-token-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeToken(file: string, token: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, token, 'utf8');
}

test('token resolution follows env, env file, project file, then Minecraft file', async (t) => {
  const root = await tempDir(t);
  const home = path.join(root, 'home');
  const envFile = path.join(root, 'env.token');
  const projectFile = path.join(root, 'run', 'config', 'playerbody.token');
  const mcFile = path.join(home, '.minecraft', 'config', 'playerbody.token');
  await writeToken(envFile, '  env-file-token\n');
  await writeToken(projectFile, '\uFEFFproject-token\r\n');
  await writeToken(mcFile, 'minecraft-token\n');

  const base = { cwd: root, platform: 'linux' as const, homedir: home };
  const env = { PLAYERBODY_TOKEN: '  env-token  ', PLAYERBODY_TOKEN_FILE: 'env.token' };

  assert.deepEqual(resolveTokenWithSource({ ...base, env }), {
    token: 'env-token',
    source: 'env-token',
  });

  assert.deepEqual(
    resolveTokenWithSource({ ...base, env: { PLAYERBODY_TOKEN_FILE: 'env.token' } }),
    { token: 'env-file-token', source: 'env-file', path: envFile },
  );

  // A whitespace-only PLAYERBODY_TOKEN is not a token and falls through.
  assert.equal(
    resolveToken({ ...base, env: { PLAYERBODY_TOKEN: '   ', PLAYERBODY_TOKEN_FILE: 'env.token' } }),
    'env-file-token',
  );

  assert.deepEqual(resolveTokenWithSource({ ...base, env: {} }), {
    token: 'project-token',
    source: 'project-file',
    path: projectFile,
  });

  await rm(projectFile);
  assert.deepEqual(resolveTokenWithSource({ ...base, env: {} }), {
    token: 'minecraft-token',
    source: 'minecraft-file',
    path: mcFile,
  });
});

test('explicit token and tokenFile take precedence over the environment', async (t) => {
  const root = await tempDir(t);
  const home = path.join(root, 'home');
  await writeToken(path.join(root, 'env.token'), 'env-file-token\n');
  await writeToken(path.join(root, 'explicit.token'), '\uFEFF explicit-token \r\n');
  const env = { PLAYERBODY_TOKEN: 'env-token', PLAYERBODY_TOKEN_FILE: 'env.token' };
  const base = { cwd: root, platform: 'linux' as const, homedir: home };

  assert.equal(resolveToken({ ...base, env, token: '  option-token  ', tokenFile: 'explicit.token' }), 'option-token');
  assert.deepEqual(resolveTokenWithSource({ ...base, env, tokenFile: 'explicit.token' }), {
    token: 'explicit-token',
    source: 'option-file',
    path: path.join(root, 'explicit.token'),
  });
});

test('selected token files fail loudly when missing or empty', async (t) => {
  const root = await tempDir(t);
  const base = { cwd: root, platform: 'linux' as const, homedir: path.join(root, 'home') };
  await writeToken(path.join(root, 'empty.token'), ' \r\n\t');

  assert.throws(
    () => resolveToken({ ...base, env: {}, tokenFile: 'missing.token' }),
    (error: unknown) => error instanceof TokenResolutionError && /Unable to read/.test(error.message),
  );
  assert.throws(
    () => resolveToken({ ...base, env: {}, tokenFile: 'empty.token' }),
    (error: unknown) => error instanceof TokenResolutionError && /empty/.test(error.message),
  );
  assert.throws(
    () => resolveToken({ ...base, env: { PLAYERBODY_TOKEN_FILE: 'missing-env.token' } }),
    (error: unknown) => error instanceof TokenResolutionError && /Unable to read/.test(error.message),
  );
});

test('missing tokens report all searched locations without leaking a token', async (t) => {
  const root = await tempDir(t);
  const home = path.join(root, 'home');
  assert.throws(
    () => resolveToken({ cwd: root, platform: 'linux', homedir: home, env: {} }),
    (error: unknown) => {
      assert.ok(error instanceof TokenResolutionError);
      assert.match(error.message, /PLAYERBODY_TOKEN/);
      assert.match(error.message, /playerbody\.token/);
      return true;
    },
  );
});

test('minecraftTokenPath follows platform directory conventions', () => {
  const home = path.join('home', 'steve');
  assert.equal(
    minecraftTokenPath({ platform: 'linux', homedir: home, env: {} }),
    path.join(home, '.minecraft', 'config', 'playerbody.token'),
  );
  assert.equal(
    minecraftTokenPath({ platform: 'darwin', homedir: home, env: {} }),
    path.join(home, 'Library', 'Application Support', 'minecraft', 'config', 'playerbody.token'),
  );

  const windowsHome = path.join('Users', 'Steve');
  const appData = path.join(windowsHome, 'AppData', 'Roaming');
  assert.equal(
    minecraftTokenPath({ platform: 'win32', homedir: windowsHome, env: { APPDATA: appData } }),
    path.join(appData, '.minecraft', 'config', 'playerbody.token'),
  );
  assert.equal(
    minecraftTokenPath({ platform: 'win32', homedir: windowsHome, env: {} }),
    path.join(windowsHome, 'AppData', 'Roaming', '.minecraft', 'config', 'playerbody.token'),
  );
});
