import { readFileSync } from 'node:fs';
import { homedir as osHomedir } from 'node:os';
import path from 'node:path';

export type TokenSource =
  | 'option-token'
  | 'option-file'
  | 'env-token'
  | 'env-file'
  | 'project-file'
  | 'minecraft-file';

export interface TokenResolutionOptions {
  /** Highest-priority explicit token (for example from an embedding application). */
  token?: string;
  /** Explicit token file. This wins over environment variables when supplied. */
  tokenFile?: string;
  env?: NodeJS.ProcessEnv;
  /** Base for relative token paths. Defaults to process.cwd(). */
  cwd?: string;
  platform?: NodeJS.Platform;
  homedir?: string;
  appData?: string;
}

export interface ResolvedToken {
  token: string;
  source: TokenSource;
  path?: string;
}

export class TokenResolutionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'TokenResolutionError';
  }
}

function isMissingFileError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function readTokenFile(file: string, required: boolean): string | undefined {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (!required && isMissingFileError(error)) return undefined;
    const reason = error instanceof Error ? error.message : String(error);
    throw new TokenResolutionError(`Unable to read PlayerBody token file ${file}: ${reason}`, { cause: error });
  }

  const token = text.replace(/^\uFEFF/, '').trim();
  if (token.length === 0) {
    if (required) throw new TokenResolutionError(`PlayerBody token file is empty: ${file}`);
    return undefined;
  }
  return token;
}

/** Path of the token in the platform's normal Minecraft directory. */
export function minecraftTokenPath(options: {
  platform?: NodeJS.Platform;
  homedir?: string;
  appData?: string;
  env?: NodeJS.ProcessEnv;
} = {}): string {
  const platform = options.platform ?? process.platform;
  const home = options.homedir ?? osHomedir();
  const env = options.env ?? process.env;
  const parts = ['config', 'playerbody.token'];

  if (platform === 'win32') {
    const appData = options.appData ?? env.APPDATA ?? path.join(home, 'AppData', 'Roaming');
    return path.join(appData, '.minecraft', ...parts);
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'minecraft', ...parts);
  }
  return path.join(home, '.minecraft', ...parts);
}

/**
 * Resolve the PlayerBody bearer token.
 *
 * Precedence: explicit token, explicit tokenFile, PLAYERBODY_TOKEN,
 * PLAYERBODY_TOKEN_FILE, ./run/config/playerbody.token, then the platform's
 * .minecraft/config/playerbody.token. A selected file that cannot be read is
 * an error; default-location files that do not exist are skipped.
 */
export function resolveTokenWithSource(options: TokenResolutionOptions = {}): ResolvedToken {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = options.homedir ?? osHomedir();

  const explicitToken = options.token?.trim();
  if (explicitToken) return { token: explicitToken, source: 'option-token' };

  if (options.tokenFile !== undefined) {
    const file = path.resolve(cwd, options.tokenFile);
    const token = readTokenFile(file, true);
    return { token: token as string, source: 'option-file', path: file };
  }

  const envToken = env.PLAYERBODY_TOKEN?.trim();
  if (envToken) return { token: envToken, source: 'env-token' };

  const envFile = env.PLAYERBODY_TOKEN_FILE?.trim();
  if (envFile) {
    const file = path.resolve(cwd, envFile);
    const token = readTokenFile(file, true);
    return { token: token as string, source: 'env-file', path: file };
  }

  const projectFile = path.resolve(cwd, 'run', 'config', 'playerbody.token');
  const projectToken = readTokenFile(projectFile, false);
  if (projectToken) return { token: projectToken, source: 'project-file', path: projectFile };

  const mcFile = minecraftTokenPath({
    platform,
    homedir: home,
    appData: options.appData,
    env,
  });
  const mcToken = readTokenFile(mcFile, false);
  if (mcToken) return { token: mcToken, source: 'minecraft-file', path: mcFile };

  throw new TokenResolutionError(
    'No PlayerBody token found. Set PLAYERBODY_TOKEN or PLAYERBODY_TOKEN_FILE, or create ' +
      `${projectFile} or ${mcFile}.`,
  );
}

/** Resolve the PlayerBody bearer token. See resolveTokenWithSource for precedence. */
export function resolveToken(options: TokenResolutionOptions = {}): string {
  return resolveTokenWithSource(options).token;
}
