import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BodyClient } from '../src/client.ts';
import type { InputRequest } from '../src/types.ts';
import { walkTo } from '../src/walk.ts';
import { makeState, respondJson, startServer } from './helpers.ts';

test('walkTo returns an aborted result and leaves POST /v0/stop to the caller', async (t) => {
  const server = await startServer((request, response) => {
    if (request.method === 'GET' && request.path === '/v0/state') {
      respondJson(
        response,
        200,
        makeState({ yaw: -90 }, { now_ms: Date.now() }),
      );
    } else if (request.method === 'POST' && request.path === '/v0/input') {
      const body = request.body as InputRequest;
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
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'walk-token' });
  const controller = new AbortController();
  const reason = new Error('operator cancelled');
  const timer = setTimeout(() => controller.abort(reason), 55);
  t.after(() => clearTimeout(timer));

  const result = await walkTo(client, {
    x: 100,
    z: 0,
    timeoutMs: 5000,
    pollIntervalMs: 10,
    signal: controller.signal,
  });
  clearTimeout(timer);

  assert.equal(result.ok, false);
  assert.equal(result.reached, false);
  assert.equal(result.reason, 'aborted');
  assert.equal(result.error?.code, 'aborted');
  assert.equal(result.error?.message, 'operator cancelled');
  assert.equal(result.position?.x, 0);
  assert.ok(result.seq >= 1, 'the walk should have sent at least one input before aborting');
  assert.equal(
    server.requests.filter((request) => request.path === '/v0/stop').length,
    0,
    'walkTo itself must not call stop',
  );

  await client.stop();
  assert.equal(
    server.requests.filter((request) => request.path === '/v0/stop').length,
    1,
  );
});

test('walkTo retries after a 409 input race until the timeout budget expires', async (t) => {
  const inputSeqs: number[] = [];
  const server = await startServer((request, response) => {
    if (request.method === 'GET' && request.path === '/v0/state') {
      respondJson(response, 200, makeState({ yaw: -90 }, { now_ms: Date.now() }));
    } else if (request.method === 'POST' && request.path === '/v0/input') {
      inputSeqs.push((request.body as InputRequest).seq);
      respondJson(response, 409, {
        ok: false,
        error: { code: 'not_in_world', message: 'The player left the world' },
      });
    } else {
      respondJson(response, 404, { ok: false, error: { code: 'not_found', message: 'no route' } });
    }
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'walk-token' });

  const result = await walkTo(client, {
    x: 100,
    z: 0,
    timeoutMs: 90,
    pollIntervalMs: 10,
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'timeout');
  assert.equal(result.error?.code, 'timeout');
  assert.equal(result.reached, false);
  assert.ok(inputSeqs.length >= 2, 'the 409 should not end the walk');
  assert.ok(result.seq >= inputSeqs.length);
  for (let index = 1; index < inputSeqs.length; index += 1) {
    assert.ok(
      inputSeqs[index]! > inputSeqs[index - 1]!,
      'retried input sequence numbers must remain strictly increasing',
    );
  }
});

test('walkTo waits through disconnects and resumes with the next monotonic seq', async (t) => {
  let stateCalls = 0;
  const inputSeqs: number[] = [];
  const server = await startServer((request, response) => {
    if (request.method === 'GET' && request.path === '/v0/state') {
      stateCalls += 1;
      if (stateCalls === 1 || stateCalls === 4) {
        respondJson(
          response,
          200,
          makeState(undefined, {
            connected: false,
            player: undefined,
            now_ms: 1000 + stateCalls * 10,
          }),
        );
      } else if (stateCalls >= 5) {
        respondJson(
          response,
          200,
          makeState(
            { position: { x: 0.6, y: 64, z: 0 }, yaw: -90 },
            { now_ms: 1000 + stateCalls * 10 },
          ),
        );
      } else {
        respondJson(
          response,
          200,
          makeState({ yaw: -90 }, { now_ms: 1000 + stateCalls * 10 }),
        );
      }
    } else if (request.method === 'POST' && request.path === '/v0/input') {
      const body = request.body as InputRequest;
      inputSeqs.push(body.seq);
      respondJson(response, 200, {
        ok: true,
        accepted_seq: body.seq,
        lease_remaining_ms: 240,
      });
    } else {
      respondJson(response, 404, { ok: false, error: { code: 'not_found', message: 'no route' } });
    }
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'walk-token' });

  const result = await walkTo(client, {
    x: 1,
    z: 0,
    stopRadius: 0.5,
    timeoutMs: 1000,
    pollIntervalMs: 10,
  });

  assert.equal(result.ok, true);
  assert.equal(result.reached, true);
  assert.equal(result.reason, 'arrived');
  assert.equal(result.seq, 1);
  assert.deepEqual(inputSeqs, [1]);
  assert.equal(stateCalls, 5);
  assert.equal(result.position?.x, 0.6);
  assert.ok(Math.abs((result.distance ?? Number.NaN) - 0.4) < 1e-9);
});

test('a timeout after a disconnect reports the last connected position', async (t) => {
  let stateCalls = 0;
  const server = await startServer((request, response) => {
    if (request.method === 'GET' && request.path === '/v0/state') {
      stateCalls += 1;
      if (stateCalls === 1) {
        respondJson(response, 200, makeState({ yaw: -90 }, { now_ms: 1000 }));
      } else {
        respondJson(
          response,
          200,
          makeState(undefined, {
            connected: false,
            player: undefined,
            now_ms: 1000 + stateCalls * 10,
          }),
        );
      }
    } else {
      respondJson(response, 404, { ok: false, error: { code: 'not_found', message: 'no route' } });
    }
  });
  t.after(() => server.close());
  const client = new BodyClient({ baseUrl: server.baseUrl, token: 'walk-token' });

  const result = await walkTo(client, {
    x: 100,
    z: 0,
    timeoutMs: 70,
    pollIntervalMs: 10,
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'timeout');
  assert.equal(result.seq, 0, 'no input is sent while disconnected');
  assert.equal(result.position?.x, 0, 'the last connected position is retained');
  assert.equal(result.distance, 100);
  assert.ok(stateCalls >= 3);
});
