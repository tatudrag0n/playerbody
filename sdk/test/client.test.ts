import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { BodyClient, BodyHttpError, WaitForWorldTimeoutError } from '../src/client.ts';
import { TokenResolutionError } from '../src/token.ts';
import type { InputRequest } from '../src/types.ts';
import { makeState, respondJson, startServer } from './helpers.ts';

test('BodyClient uses the protocol routes, bodies, and bearer auth rules', async (t) => {
  const server = await startServer((request, response) => {
    switch (`${request.method} ${request.path}`) {
      case 'GET /v0/health':
        respondJson(response, 200, { ok: true, protocol: 0 });
        break;
      case 'GET /v0/state':
        respondJson(response, 200, makeState({ name: 'Alex' }));
        break;
      case 'POST /v0/input': {
        const body = request.body as InputRequest;
        respondJson(response, 200, {
          ok: true,
          accepted_seq: body.seq,
          lease_remaining_ms: 225,
        });
        break;
      }
      case 'POST /v0/stop':
        respondJson(response, 200, { ok: true });
        break;
      default:
        respondJson(response, 404, { ok: false, error: { code: 'not_found', message: 'no route' } });
    }
  });
  t.after(() => server.close());

  // The trailing slash checks base URL normalization as well.
  const client = new BodyClient({ baseUrl: `${server.baseUrl}/`, token: 's3cret' });
  const health = await client.health();
  const state = await client.state();
  const input = {
    seq: 4,
    lease_ms: 250,
    keys: { forward: true, sprint: true, attack: true, use: false },
    look: { yaw: -90, pitch: 12.5 },
    select_slot: 3,
    close_screen: false,
  };
  const accepted = await client.input(input);
  const stopped = await client.stop();

  assert.deepEqual(health, { ok: true, protocol: 0 });
  assert.equal(state.player?.name, 'Alex');
  assert.deepEqual(accepted, { ok: true, accepted_seq: 4, lease_remaining_ms: 225 });
  assert.deepEqual(stopped, { ok: true });

  assert.deepEqual(
    server.requests.map((request) => `${request.method} ${request.path}`),
    ['GET /v0/health', 'GET /v0/state', 'POST /v0/input', 'POST /v0/stop'],
  );
  assert.equal(server.requests[0]?.headers.authorization, undefined);
  for (const request of server.requests.slice(1)) {
    assert.equal(request.headers.authorization, 'Bearer s3cret');
  }
  assert.match(String(server.requests[2]?.headers['content-type']), /^application\/json/);
  assert.deepEqual(server.requests[2]?.body, input);
  assert.equal(server.requests[3]?.rawBody, '');
});

test('a 409 input response becomes BodyHttpError with server code, message, and body', async (t) => {
  const errorBody = {
    ok: false,
    error: { code: 'not_in_world', message: 'The player is not in a world' },
  };
  const server = await startServer((_request, response) => {
    respondJson(response, 409, errorBody);
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'token' });

  await assert.rejects(client.input({ seq: 7 }), (error: unknown) => {
    assert.ok(error instanceof BodyHttpError);
    assert.equal(error.name, 'BodyHttpError');
    assert.equal(error.status, 409);
    assert.equal(error.code, 'not_in_world');
    assert.equal(error.serverMessage, 'The player is not in a world');
    assert.equal(error.message, 'The player is not in a world');
    assert.deepEqual(error.body, errorBody);
    return true;
  });
});

test('non-JSON HTTP errors are preserved and an empty stop response succeeds', async (t) => {
  const server = await startServer((request, response) => {
    if (request.method === 'POST' && request.path === '/v0/stop') {
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(500, { 'content-type': 'text/plain' });
    response.end('upstream exploded');
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'token' });

  assert.deepEqual(await client.stop(), { ok: true });
  await assert.rejects(client.input({ seq: 1 }), (error: unknown) => {
    assert.ok(error instanceof BodyHttpError);
    assert.equal(error.status, 500);
    assert.equal(error.code, undefined);
    assert.match(error.message, /HTTP 500/);
    assert.equal(error.body, 'upstream exploded');
    return true;
  });
});

test('waitForWorld polls through disconnected and player-less states', async (t) => {
  let stateCalls = 0;
  const server = await startServer((request, response) => {
    assert.equal(request.method, 'GET');
    assert.equal(request.path, '/v0/state');
    stateCalls += 1;
    if (stateCalls === 1) {
      respondJson(response, 200, makeState(undefined, { connected: false, player: undefined }));
    } else if (stateCalls === 2) {
      respondJson(response, 200, makeState(undefined, { connected: true, player: undefined }));
    } else {
      respondJson(response, 200, makeState({ name: 'Alex' }, { now_ms: 1111 }));
    }
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'wait-token' });

  const state = await client.waitForWorld({ timeoutMs: 1000, pollIntervalMs: 5 });
  assert.equal(stateCalls, 3);
  assert.equal(state.player?.name, 'Alex');
  assert.equal(state.now_ms, 1111);
  assert.equal(server.requests.length, 3);
  for (const request of server.requests) {
    assert.equal(request.headers.authorization, 'Bearer wait-token');
  }
});

test('waitForWorld throws WaitForWorldTimeoutError after its budget expires', async (t) => {
  const server = await startServer((_request, response) => {
    respondJson(response, 200, makeState(undefined, { connected: false, player: undefined }));
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'token' });

  const startedAt = Date.now();
  await assert.rejects(
    client.waitForWorld({ timeoutMs: 200, pollIntervalMs: 5 }),
    (error: unknown) => {
      assert.ok(error instanceof WaitForWorldTimeoutError);
      assert.equal(error.timeoutMs, 200);
      assert.match(error.message, /Timed out after 200 ms/);
      return true;
    },
  );
  assert.ok(Date.now() - startedAt >= 150, 'timeout should use the requested budget');
  assert.ok(server.requests.length >= 2, 'waitForWorld should poll more than once');
});

test('waitForWorld propagates a caller abort reason', async (t) => {
  const server = await startServer((_request, response) => {
    respondJson(response, 200, makeState(undefined, { connected: false, player: undefined }));
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'token' });
  const controller = new AbortController();
  const reason = new Error('cancelled by caller');
  const timer = setTimeout(() => controller.abort(reason), 25);
  t.after(() => clearTimeout(timer));

  await assert.rejects(
    client.waitForWorld({ timeoutMs: 1000, pollIntervalMs: 5, signal: controller.signal }),
    (error: unknown) => error === reason,
  );
});

test('health does not resolve a token and authenticated calls resolve it lazily', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'playerbody-sdk-client-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const server = await startServer((request, response) => {
    if (request.path === '/v0/health') respondJson(response, 200, { ok: true });
    else respondJson(response, 200, makeState());
  });
  t.after(() => server.close());
  const client = new BodyClient({
    baseUrl: server.baseUrl,
    cwd: root,
    env: {},
    homedir: path.join(root, 'home'),
  });

  assert.deepEqual(await client.health(), { ok: true });
  assert.equal(server.requests[0]?.headers.authorization, undefined);
  await assert.rejects(client.state(), (error: unknown) => error instanceof TokenResolutionError);
  assert.equal(server.requests.length, 1, 'no state request should be sent without a token');
});
