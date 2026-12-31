import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  CliUsageError,
  parseCliArgs,
  type CliReport,
} from '../src/cli.ts';
import type { InputRequest } from '../src/types.ts';
import { makeState, respondJson, runCli, startServer } from './helpers.ts';

test('parseCliArgs handles required flags, negative numbers, defaults, help, and usage errors', () => {
  const parsed = parseCliArgs([
    'walk-to',
    '--x',
    '-2.5',
    '--z=3',
    '--url',
    'http://127.0.0.1:9999',
    '--token-file',
    'tokens/p.token',
    '--timeout-ms',
    '1200',
    '--stop-radius',
    '0.25',
    '--json',
  ]);
  assert.equal(parsed.kind, 'run');
  if (parsed.kind !== 'run') throw new Error('expected run arguments');
  assert.deepEqual(parsed.args, {
    x: -2.5,
    z: 3,
    url: 'http://127.0.0.1:9999',
    tokenFile: 'tokens/p.token',
    timeoutMs: 1200,
    stopRadius: 0.25,
    json: true,
  });

  const defaults = parseCliArgs(['walk-to', '--x', '0', '--z', '0']);
  assert.equal(defaults.kind, 'run');
  if (defaults.kind !== 'run') throw new Error('expected run arguments');
  assert.deepEqual(defaults.args, {
    x: 0,
    z: 0,
    timeoutMs: 30_000,
    stopRadius: 0.5,
    json: false,
  });

  assert.deepEqual(parseCliArgs(['walk-to', '--help']), { kind: 'help' });
  assert.deepEqual(parseCliArgs(['--help']), { kind: 'help' });
  assert.throws(() => parseCliArgs([]), CliUsageError);
  assert.throws(
    () => parseCliArgs(['walk-to', '--x', '1']),
    (error: unknown) => error instanceof CliUsageError && /--z/.test(error.message),
  );
  assert.throws(() => parseCliArgs(['walk-to', '--x', '1', '--z', '2', '--timeout-ms', '0']), CliUsageError);
  assert.throws(() => parseCliArgs(['walk-to', '--x', '1', '--z', '2', '--stop-radius', '-1']), CliUsageError);
  assert.throws(() => parseCliArgs(['walk-to', '--x', '1', '--z', '2', '--wat']), CliUsageError);
});

test('help succeeds and invalid CLI usage exits 2 on stderr', async () => {
  const help = await runCli(['--help']);
  assert.equal(help.code, 0);
  assert.equal(help.signal, null);
  assert.match(help.stdout, /Usage: node sdk\/src\/cli\.ts walk-to/);
  assert.equal(help.stderr, '');

  const invalid = await runCli(['walk-to', '--x', '1']);
  assert.equal(invalid.code, 2);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /missing required option --z/);
  assert.match(invalid.stderr, /Usage:/);
});

test('walk-to reaches the waypoint, emits JSON, and always calls stop', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'playerbody-sdk-cli-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tokenFile = path.join(root, 'playerbody.token');
  await writeFile(tokenFile, 'cli-secret\n', 'utf8');

  let positionX = 0;
  let stateCalls = 0;
  const inputRequests: InputRequest[] = [];
  const server = await startServer((request, response) => {
    if (request.method === 'GET' && request.path === '/v0/state') {
      stateCalls += 1;
      respondJson(
        response,
        200,
        makeState(
          { position: { x: positionX, y: 64, z: 0 }, yaw: -90 },
          { now_ms: 1000 + stateCalls * 50 },
        ),
      );
    } else if (request.method === 'POST' && request.path === '/v0/input') {
      const body = request.body as InputRequest;
      inputRequests.push(body);
      if (body.keys?.forward) positionX = 0.6;
      respondJson(response, 200, {
        ok: true,
        accepted_seq: body.seq,
        lease_remaining_ms: 240,
      });
    } else if (request.method === 'POST' && request.path === '/v0/stop') {
      respondJson(response, 200, { ok: true });
    } else {
      respondJson(response, 404, { ok: false, error: { code: 'not_found', message: 'no route' } });
    }
  });
  t.after(() => server.close());

  const run = await runCli([
    'walk-to',
    '--x', '1',
    '--z', '0',
    '--url', server.baseUrl,
    '--token-file', tokenFile,
    '--timeout-ms', '3000',
    '--stop-radius', '0.5',
    '--json',
  ], { timeoutMs: 8000 });

  assert.equal(run.signal, null);
  assert.equal(run.code, 0, `stdout: ${run.stdout}\nstderr: ${run.stderr}`);
  assert.equal(run.stderr, '');
  assert.equal(run.stdout.trim().split('\n').length, 1, '--json should emit exactly one line');
  const report = JSON.parse(run.stdout) as CliReport;
  assert.equal(report.ok, true);
  assert.equal(report.reached, true);
  assert.equal(report.reason, 'arrived');
  assert.deepEqual(report.target, { x: 1, z: 0 });
  assert.equal(report.stopRadius, 0.5);
  assert.equal(report.seq, 1);
  assert.equal(report.position?.x, 0.6);
  assert.ok(Math.abs((report.distance ?? Number.NaN) - 0.4) < 1e-9);
  assert.ok(report.elapsedMs >= 0);
  assert.deepEqual(report.stop, { ok: true });
  assert.equal(report.error, undefined);

  assert.equal(inputRequests.length, 1);
  const input = inputRequests[0]!;
  assert.equal(input.seq, 1);
  assert.equal(input.lease_ms, 250);
  assert.equal(input.keys?.forward, true);
  assert.equal(input.keys?.sprint, true);
  assert.deepEqual(input.look, { yaw: -90, pitch: 0 });

  const stateRequests = server.requests.filter((request) => request.path === '/v0/state');
  const stopRequests = server.requests.filter((request) => request.path === '/v0/stop');
  assert.equal(stateRequests.length, 3, 'one waitForWorld poll plus two loop polls');
  assert.equal(stopRequests.length, 1);
  assert.equal(server.requests.at(-1)?.path, '/v0/stop');
  for (const request of server.requests) {
    if (request.path === '/v0/health') continue;
    assert.equal(request.headers.authorization, 'Bearer cli-secret');
  }
});

test('walk-to times out with JSON and still stops, polling near 20 Hz', async (t) => {
  const inputSeqs: number[] = [];
  const server = await startServer((request, response) => {
    if (request.method === 'GET' && request.path === '/v0/state') {
      respondJson(
        response,
        200,
        makeState({ yaw: -90 }, { now_ms: Date.now() }),
      );
    } else if (request.method === 'POST' && request.path === '/v0/input') {
      const body = request.body as InputRequest;
      inputSeqs.push(body.seq);
      respondJson(response, 200, {
        ok: true,
        accepted_seq: body.seq,
        lease_remaining_ms: 240,
      });
    } else if (request.method === 'POST' && request.path === '/v0/stop') {
      respondJson(response, 200, { ok: true });
    } else {
      respondJson(response, 404, { ok: false, error: { code: 'not_found', message: 'no route' } });
    }
  });
  t.after(() => server.close());

  const run = await runCli([
    'walk-to',
    '--x', '100',
    '--z', '0',
    '--url', server.baseUrl,
    '--timeout-ms', '260',
    '--json',
  ], {
    env: { PLAYERBODY_TOKEN: 'env-cli-token' },
    timeoutMs: 8000,
  });

  assert.equal(run.signal, null);
  assert.equal(run.code, 1, `stdout: ${run.stdout}\nstderr: ${run.stderr}`);
  assert.equal(run.stderr, '');
  assert.equal(run.stdout.trim().split('\n').length, 1);
  const report = JSON.parse(run.stdout) as CliReport;
  assert.equal(report.ok, false);
  assert.equal(report.reached, false);
  assert.equal(report.reason, 'timeout');
  assert.equal(report.error?.code, 'timeout');
  assert.match(report.error?.message ?? '', /Timed out after 260 ms/);
  assert.deepEqual(report.target, { x: 100, z: 0 });
  assert.equal(report.position?.x, 0);
  assert.equal(report.distance, 100);
  assert.ok(report.elapsedMs >= 220, `elapsedMs was ${report.elapsedMs}`);
  assert.deepEqual(report.stop, { ok: true });
  assert.ok(inputSeqs.length >= 2);
  assert.deepEqual(inputSeqs, inputSeqs.map((_seq, index) => index + 1));
  assert.equal(report.seq, inputSeqs.length);

  const stateRequests = server.requests.filter((request) => request.path === '/v0/state');
  assert.ok(stateRequests.length >= 4, 'should poll repeatedly during the timeout window');
  const intervals = stateRequests
    .slice(2)
    .map((request, index) => request.timestampMs - stateRequests[index + 1]!.timestampMs)
    .sort((a, b) => a - b);
  const medianInterval = intervals[Math.floor(intervals.length / 2)]!;
  assert.ok(medianInterval >= 30 && medianInterval <= 200, `median poll interval was ${medianInterval} ms`);

  const stopRequests = server.requests.filter((request) => request.path === '/v0/stop');
  assert.equal(stopRequests.length, 1);
  assert.equal(server.requests.at(-1)?.path, '/v0/stop');
  for (const request of server.requests) {
    assert.equal(request.headers.authorization, 'Bearer env-cli-token');
  }
});
