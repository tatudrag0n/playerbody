import { sleep } from './sleep.ts';
import { resolveToken } from './token.ts';
import type {
  HealthResponse,
  InputAccepted,
  InputRequest,
  StopResponse,
  WorldState,
} from './types.ts';

export const DEFAULT_BASE_URL = 'http://127.0.0.1:8734';
export const DEFAULT_WAIT_TIMEOUT_MS = 30_000;
export const DEFAULT_WAIT_POLL_INTERVAL_MS = 100;

export interface BodyClientOptions {
  /** PlayerBody base URL. Defaults to http://127.0.0.1:8734. */
  baseUrl?: string;
  /** Explicit bearer token. Takes precedence over tokenFile and environment variables. */
  token?: string;
  /** Explicit token file. Takes precedence over environment variables when supplied. */
  tokenFile?: string;
  /** Base directory for relative token paths. Defaults to process.cwd() at construction. */
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homedir?: string;
  appData?: string;
}

export interface WaitForWorldOptions {
  /** Total time to wait for a connected player. Defaults to 30000 ms. */
  timeoutMs?: number;
  /** Delay between state polls. Defaults to 100 ms. */
  pollIntervalMs?: number;
  /** Abort waiting and all in-flight requests. */
  signal?: AbortSignal;
}

/** A non-2xx PlayerBody HTTP response. */
export class BodyHttpError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly serverMessage: string | undefined;
  readonly body: unknown;

  constructor(status: number, body: unknown, statusText = '') {
    const detail = errorDetail(body);
    super(
      detail.message ??
        `PlayerBody request failed with HTTP ${status}${statusText ? ` ${statusText}` : ''}`,
    );
    this.name = 'BodyHttpError';
    this.status = status;
    this.code = detail.code;
    this.serverMessage = detail.message;
    this.body = body;
  }
}

export class WaitForWorldTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`Timed out after ${timeoutMs} ms waiting for a PlayerBody world`);
    this.name = 'WaitForWorldTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

function errorDetail(body: unknown): { code: string | undefined; message: string | undefined } {
  if (typeof body !== 'object' || body === null || !('error' in body)) {
    return { code: undefined, message: undefined };
  }
  const error = (body as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) {
    return { code: undefined, message: undefined };
  }
  const code = 'code' in error ? (error as { code?: unknown }).code : undefined;
  const message = 'message' in error ? (error as { message?: unknown }).message : undefined;
  return {
    code: typeof code === 'string' ? code : undefined,
    message: typeof message === 'string' ? message : undefined,
  };
}

function parseResponseBody(text: string): unknown {
  if (text.trim().length === 0) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export class BodyClient {
  readonly baseUrl: string;

  #tokenOption: string | undefined;
  #tokenFile: string | undefined;
  #cwd: string;
  #env: NodeJS.ProcessEnv;
  #platform: NodeJS.Platform;
  #homedir: string | undefined;
  #appData: string | undefined;
  #resolvedToken: string | undefined;

  constructor(options: BodyClientOptions = {}) {
    const rawBaseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).trim();
    if (rawBaseUrl.length === 0) {
      throw new TypeError('PlayerBody base URL must not be empty');
    }

    let parsed: URL;
    try {
      parsed = new URL(rawBaseUrl);
    } catch (error) {
      throw new TypeError(`Invalid PlayerBody base URL: ${rawBaseUrl}`, { cause: error });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new TypeError(`PlayerBody base URL must use http or https: ${rawBaseUrl}`);
    }
    if (parsed.search.length > 0 || parsed.hash.length > 0) {
      throw new TypeError('PlayerBody base URL must not contain a query string or fragment');
    }

    this.baseUrl = rawBaseUrl.replace(/\/+$/, '');
    this.#tokenOption = options.token;
    this.#tokenFile = options.tokenFile;
    this.#cwd = options.cwd ?? process.cwd();
    this.#env = options.env ?? process.env;
    this.#platform = options.platform ?? process.platform;
    this.#homedir = options.homedir;
    this.#appData = options.appData;
  }

  /** GET /v0/health. This endpoint does not send Authorization. */
  health(signal?: AbortSignal): Promise<HealthResponse> {
    return this.#request<HealthResponse>('GET', '/v0/health', undefined, false, signal);
  }

  /** GET /v0/state with the bearer token. */
  state(signal?: AbortSignal): Promise<WorldState> {
    return this.#request<WorldState>('GET', '/v0/state', undefined, true, signal);
  }

  /** POST /v0/input with the bearer token. A 409 response is thrown as BodyHttpError. */
  input(request: InputRequest, signal?: AbortSignal): Promise<InputAccepted> {
    return this.#request<InputAccepted>('POST', '/v0/input', request, true, signal);
  }

  /** POST /v0/stop with the bearer token. An empty successful response is accepted. */
  stop(signal?: AbortSignal): Promise<StopResponse> {
    return this.#request<StopResponse>('POST', '/v0/stop', undefined, true, signal, true);
  }

  /** POST /v0/respawn. Requests the vanilla death-screen respawn exactly once. */
  respawn(signal?: AbortSignal): Promise<{ ok: boolean }> {
    return this.#request<{ ok: boolean }>('POST', '/v0/respawn', undefined, true, signal);
  }

  /** POST /v0/screen/open. Opens the player inventory screen if none is open. */
  openInventory(signal?: AbortSignal): Promise<{ ok: boolean }> {
    return this.#request<{ ok: boolean }>('POST', '/v0/screen/open', undefined, true, signal);
  }

  /** POST /v0/screen/click. Clicks a slot in the currently open container screen. */
  clickSlot(slot: number, button = 0, mode: 'pickup' | 'quick_move' | 'swap' | 'throw' = 'pickup', signal?: AbortSignal): Promise<{ ok: boolean }> {
    return this.#request<{ ok: boolean }>('POST', '/v0/screen/click', { slot, button, mode }, true, signal);
  }

  /**
   * Poll GET /v0/state until the server reports both connected and a player.
   * Throws WaitForWorldTimeoutError on timeout, or the abort reason when signal aborts.
   */
  async waitForWorld(options: WaitForWorldOptions = {}): Promise<WorldState> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_WAIT_POLL_INTERVAL_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new RangeError('timeoutMs must be a finite number greater than or equal to 0');
    }
    if (!Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
      throw new RangeError('pollIntervalMs must be a finite number greater than 0');
    }

    const externalSignal = options.signal;
    if (externalSignal?.aborted) throw externalSignal.reason ?? new Error('Aborted');
    if (timeoutMs === 0) throw new WaitForWorldTimeoutError(timeoutMs);

    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new WaitForWorldTimeoutError(timeoutMs));
    }, timeoutMs);
    const combinedSignal = externalSignal
      ? AbortSignal.any([externalSignal, timeoutController.signal])
      : timeoutController.signal;

    try {
      for (;;) {
        if (combinedSignal.aborted) throw combinedSignal.reason ?? new Error('Aborted');
        const state = await this.state(combinedSignal);
        if (state.connected && state.player) return state;
        await sleep(pollIntervalMs, combinedSignal);
      }
    } catch (error) {
      if (combinedSignal.aborted) throw combinedSignal.reason ?? error;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  #getToken(): string {
    if (this.#resolvedToken === undefined) {
      this.#resolvedToken = resolveToken({
        token: this.#tokenOption,
        tokenFile: this.#tokenFile,
        cwd: this.#cwd,
        env: this.#env,
        platform: this.#platform,
        homedir: this.#homedir,
        appData: this.#appData,
      });
    }
    return this.#resolvedToken;
  }

  async #request<T>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    authenticated: boolean,
    signal: AbortSignal | undefined,
    allowEmpty = false,
  ): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (authenticated) headers.authorization = `Bearer ${this.#getToken()}`;

    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    if (signal !== undefined) init.signal = signal;

    const response = await fetch(`${this.baseUrl}${path}`, init);
    const text = await response.text();
    const parsed = parseResponseBody(text);

    if (!response.ok) {
      throw new BodyHttpError(response.status, parsed, response.statusText);
    }
    if (parsed === undefined) {
      if (allowEmpty) return { ok: true } as T;
      throw new Error(`PlayerBody ${method} ${path} returned an empty response`);
    }
    return parsed as T;
  }
}
