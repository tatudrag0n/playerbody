import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { PlayerState, WorldState } from '../src/types.ts';

export interface RecordedRequest {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: unknown;
  rawBody: string;
  timestampMs: number;
}

export type FakeHandler = (
  request: RecordedRequest,
  response: ServerResponse,
) => void | Promise<void>;

export interface FakeServer {
  baseUrl: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

export function respondJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

export async function startServer(handler: FakeHandler): Promise<FakeServer> {
  const requests: RecordedRequest[] = [];
  const server = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
      }
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let body: unknown = undefined;
      if (rawBody.trim().length > 0) {
        try {
          body = JSON.parse(rawBody) as unknown;
        } catch {
          body = rawBody;
        }
      }
      const recorded: RecordedRequest = {
        method: request.method ?? '',
        path: request.url ?? '',
        headers: request.headers,
        body,
        rawBody,
        timestampMs: Date.now(),
      };
      requests.push(recorded);
      try {
        await handler(recorded, response);
      } catch (error) {
        if (!response.headersSent) {
          respondJson(response, 500, {
            ok: false,
            error: {
              code: 'test_handler_error',
              message: error instanceof Error ? error.message : String(error),
            },
          });
        } else {
          response.end();
        }
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('Fake server did not receive a TCP port');
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}

export function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  const player: PlayerState = {
    name: 'Steve',
    position: { x: 0, y: 64, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    on_ground: true,
    sprinting: false,
    sneaking: false,
    in_water: false,
    health: 20,
    food: 20,
    fall_distance: 0,
    tick: 1,
    half_width: 0.3,
    height: 1.8,
    eye_height: 1.62,
    horizontal_collision: false,
    vertical_collision: false,
  };
  return { ...player, ...overrides };
}

export function makeState(
  playerOverrides: Partial<PlayerState> | undefined = {},
  stateOverrides: Partial<WorldState> = {},
): WorldState {
  return {
    protocol: 0,
    ok: true,
    now_ms: 1000,
    connected: true,
    player: makePlayer(playerOverrides ?? {}),
    ...stateOverrides,
  };
}

export interface RunCliResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export interface RunCliOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  timeoutMs?: number;
}

const sdkRoot = fileURLToPath(new URL('..', import.meta.url));
const cliPath = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

export function runCli(args: string[], options: RunCliOptions = {}): Promise<RunCliResult> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.PLAYERBODY_TOKEN;
  delete env.PLAYERBODY_TOKEN_FILE;
  Object.assign(env, options.env ?? {});

  const child = spawn(process.execPath, [cliPath, ...args], {
    cwd: options.cwd ?? sdkRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });

  return new Promise<RunCliResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
    }, options.timeoutMs ?? 10_000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
  });
}
