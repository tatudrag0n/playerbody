#!/usr/bin/env node
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { BodyClient, BodyHttpError } from './client.ts';
import { DEFAULT_STOP_RADIUS } from './follower.ts';
import { TokenResolutionError } from './token.ts';
import { DEFAULT_WALK_TIMEOUT_MS, walkTo } from './walk.ts';
import type { WalkErrorInfo, WalkResult } from './walk.ts';

const STOP_REQUEST_TIMEOUT_MS = 2_000;

export const USAGE = [
  'Usage: node sdk/src/cli.ts walk-to --x X --z Z [options]',
  '',
  'Walk horizontally to a waypoint at 20 Hz, then stop PlayerBody input.',
  '',
  'Options:',
  '  --x X               Target X coordinate (required)',
  '  --z Z               Target Z coordinate (required)',
  '  --url URL           PlayerBody server URL (default: http://127.0.0.1:8734)',
  '  --token-file PATH   Read the bearer token from PATH',
  '  --timeout-ms N      Overall timeout in milliseconds (default: 30000)',
  '  --stop-radius N     Arrival radius in blocks (default: 0.5)',
  '  --json              Print one machine-readable JSON result to stdout',
  '  -h, --help          Show this help',
].join('\n');

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

export interface WalkToArgs {
  x: number;
  z: number;
  url?: string;
  tokenFile?: string;
  timeoutMs: number;
  stopRadius: number;
  json: boolean;
}

export type ParsedCli = { kind: 'help' } | { kind: 'run'; args: WalkToArgs };

function parseFinite(option: string, raw: string): number {
  if (raw.trim().length === 0) throw new CliUsageError(`${option} requires a number`);
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new CliUsageError(`${option} must be a finite number`);
  return value;
}

function parseHttpUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new CliUsageError(`--url is not a valid URL: ${raw}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CliUsageError('--url must use http or https');
  }
  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    throw new CliUsageError('--url must not contain a query string or fragment');
  }
  return raw;
}

export function parseCliArgs(argv: string[]): ParsedCli {
  const command = argv[0];
  if (command === undefined) throw new CliUsageError("missing command (expected 'walk-to')");
  if (command === '--help' || command === '-h') return { kind: 'help' };
  if (command !== 'walk-to') throw new CliUsageError(`unknown command: ${command}`);

  let x: number | undefined;
  let z: number | undefined;
  let url: string | undefined;
  let tokenFile: string | undefined;
  let timeoutMs = DEFAULT_WALK_TIMEOUT_MS;
  let stopRadius = DEFAULT_STOP_RADIUS;
  let json = false;

  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') return { kind: 'help' };
    if (!arg.startsWith('--')) throw new CliUsageError(`unexpected argument: ${arg}`);

    const equals = arg.indexOf('=');
    const option = equals >= 0 ? arg.slice(0, equals) : arg;
    const inlineValue = equals >= 0 ? arg.slice(equals + 1) : undefined;
    const takeValue = (): string => {
      if (inlineValue !== undefined) {
        if (inlineValue.length === 0) throw new CliUsageError(`${option} requires a value`);
        return inlineValue;
      }
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new CliUsageError(`${option} requires a value`);
      }
      index += 1;
      return next;
    };

    switch (option) {
      case '--x':
        x = parseFinite(option, takeValue());
        break;
      case '--z':
        z = parseFinite(option, takeValue());
        break;
      case '--url':
        url = parseHttpUrl(takeValue());
        break;
      case '--token-file': {
        const value = takeValue();
        if (value.trim().length === 0) throw new CliUsageError('--token-file requires a path');
        tokenFile = value;
        break;
      }
      case '--timeout-ms': {
        const value = Number(takeValue());
        if (!Number.isSafeInteger(value) || value < 1) {
          throw new CliUsageError('--timeout-ms must be a positive integer');
        }
        timeoutMs = value;
        break;
      }
      case '--stop-radius': {
        const value = parseFinite(option, takeValue());
        if (value < 0) throw new CliUsageError('--stop-radius must be greater than or equal to 0');
        stopRadius = value;
        break;
      }
      case '--json':
        throw new CliUsageError('--json does not take a value');
      default:
        throw new CliUsageError(`unknown option: ${option}`);
    }
  }

  if (x === undefined) throw new CliUsageError('missing required option --x');
  if (z === undefined) throw new CliUsageError('missing required option --z');

  const args: WalkToArgs = { x, z, timeoutMs, stopRadius, json };
  if (url !== undefined) args.url = url;
  if (tokenFile !== undefined) args.tokenFile = tokenFile;
  return { kind: 'run', args };
}

export interface StopReport {
  ok: boolean;
  error?: WalkErrorInfo;
}

export interface CliReport {
  ok: boolean;
  reached: boolean;
  reason: WalkResult['reason'] | 'error';
  target: { x: number; z: number };
  stopRadius: number;
  position: WalkResult['position'];
  distance: number | null;
  elapsedMs: number;
  seq: number;
  error?: WalkErrorInfo;
  stop: StopReport;
}

function errorInfo(error: unknown): WalkErrorInfo {
  if (error instanceof BodyHttpError) {
    const info: WalkErrorInfo = {
      code: error.code ?? 'http_error',
      message: error.message,
      status: error.status,
    };
    if (error.code !== undefined) info.serverCode = error.code;
    return info;
  }
  if (error instanceof TokenResolutionError) {
    return { code: 'token_error', message: error.message };
  }
  if (error instanceof Error) {
    return { code: error.name || 'error', message: error.message };
  }
  return { code: 'error', message: String(error) };
}

function exitCodeForSignal(signalName: NodeJS.Signals | undefined): number {
  if (signalName === 'SIGINT') return 130;
  if (signalName === 'SIGTERM') return 143;
  return 1;
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatHuman(report: CliReport): string {
  const target = `(${formatNumber(report.target.x)}, ${formatNumber(report.target.z)})`;
  const distance = report.distance === null ? 'unknown' : formatNumber(report.distance);
  const position = report.position
    ? `at (${formatNumber(report.position.x)}, ${formatNumber(report.position.z)})`
    : 'position unknown';

  if (report.reason === 'arrived') {
    return `Reached ${target} in ${report.elapsedMs} ms (distance ${distance}, seq ${report.seq}).`;
  }
  if (report.reason === 'timeout') {
    return `Timed out after ${report.elapsedMs} ms before reaching ${target}: distance ${distance}, ${position}, seq ${report.seq}.`;
  }
  if (report.reason === 'aborted') {
    return `Walk aborted after ${report.elapsedMs} ms: ${report.error?.message ?? 'aborted'} (${position}, distance ${distance}, seq ${report.seq}).`;
  }
  return `Walk failed: ${report.error?.message ?? 'unknown error'}`;
}

async function attemptStop(client: BodyClient): Promise<StopReport> {
  try {
    await client.stop(AbortSignal.timeout(STOP_REQUEST_TIMEOUT_MS));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorInfo(error) };
  }
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  let parsed: ParsedCli;
  try {
    parsed = parseCliArgs(argv);
  } catch (error) {
    if (!(error instanceof CliUsageError)) throw error;
    process.stderr.write(`error: ${error.message}\n\n${USAGE}\n`);
    return 2;
  }
  if (parsed.kind === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  const args = parsed.args;
  const client = new BodyClient({ baseUrl: args.url, tokenFile: args.tokenFile });
  const controller = new AbortController();
  let signalName: NodeJS.Signals | undefined;
  const handleSignal = (name: NodeJS.Signals): void => {
    if (signalName !== undefined) return;
    signalName = name;
    controller.abort(new Error(`Received ${name}`));
  };
  const onSigint = (): void => handleSignal('SIGINT');
  const onSigterm = (): void => handleSignal('SIGTERM');
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);

  const startedAt = Date.now();
  let walk: WalkResult | undefined;
  let thrown: unknown;
  let stopReport: StopReport = {
    ok: false,
    error: { code: 'stop_not_attempted', message: 'Stop was not attempted' },
  };
  try {
    try {
      walk = await walkTo(client, {
        x: args.x,
        z: args.z,
        timeoutMs: args.timeoutMs,
        stopRadius: args.stopRadius,
        signal: controller.signal,
      });
    } catch (error) {
      thrown = error;
    }
  } finally {
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
    stopReport = await attemptStop(client);
  }

  let report: CliReport;
  if (walk !== undefined) {
    report = { ...walk, stop: stopReport };
  } else {
    report = {
      ok: false,
      reached: false,
      reason: 'error',
      target: { x: args.x, z: args.z },
      stopRadius: args.stopRadius,
      position: null,
      distance: null,
      elapsedMs: Date.now() - startedAt,
      seq: 0,
      error: errorInfo(thrown),
      stop: stopReport,
    };
  }

  let exitCode: number;
  if (report.reason === 'arrived') exitCode = 0;
  else if (report.reason === 'aborted') exitCode = exitCodeForSignal(signalName);
  else exitCode = 1;

  if (!report.stop.ok) {
    exitCode = 1;
    if (report.ok) {
      report.ok = false;
      report.error = {
        code: 'stop_failed',
        message: `Reached the target but failed to stop PlayerBody input: ${report.stop.error?.message ?? 'unknown error'}`,
      };
    }
  }

  if (args.json) process.stdout.write(`${JSON.stringify(report)}\n`);
  else process.stdout.write(`${formatHuman(report)}\n`);
  if (!report.stop.ok) {
    process.stderr.write(`warning: PlayerBody stop failed: ${report.stop.error?.message ?? 'unknown error'}\n`);
  }
  return exitCode;
}

const isEntryPoint = process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  process.exitCode = await main();
}
