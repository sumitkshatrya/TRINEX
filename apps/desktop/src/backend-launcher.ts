import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface BackendPaths {
  apiDistPath: string;
  workingDir: string;
  found: boolean;
  searchedPaths: string[];
}

export interface BackendSpawnSpec {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string | undefined>;
  windowsHide: boolean;
}

export interface BackendRuntimeStatus {
  state: 'starting' | 'running' | 'external' | 'restarting' | 'failed' | 'stopped';
  port: number;
  pid: number | null;
  restarts: number;
  lastError: string | null;
  recentLogs: string[];
  updatedAt: string;
}

export function resolveApiPaths(
  desktopDistDir: string,
  resourcesPath?: string
): BackendPaths {
  const candidates = [
    {
      apiDistPath: path.resolve(desktopDistDir, '../../api/dist/index.js'),
      workingDir: path.resolve(desktopDistDir, '../../api')
    },
    ...(resourcesPath
      ? [
          {
            apiDistPath: path.resolve(resourcesPath, 'app/apps/api/dist/index.js'),
            workingDir: path.resolve(resourcesPath, 'app/apps/api')
          },
          {
            apiDistPath: path.resolve(resourcesPath, 'apps/api/dist/index.js'),
            workingDir: path.resolve(resourcesPath, 'apps/api')
          },
          {
            apiDistPath: path.resolve(resourcesPath, 'api/dist/index.js'),
            workingDir: path.resolve(resourcesPath, 'api')
          }
        ]
      : [])
  ];

  const searchedPaths = candidates.map((c) => c.apiDistPath);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate.apiDistPath)) {
      return {
        apiDistPath: candidate.apiDistPath,
        workingDir: fs.existsSync(candidate.workingDir)
          ? candidate.workingDir
          : path.dirname(path.dirname(candidate.apiDistPath)),
        found: true,
        searchedPaths
      };
    }
  }

  return {
    apiDistPath: candidates[0]!.apiDistPath,
    workingDir: candidates[0]!.workingDir,
    found: false,
    searchedPaths
  };
}

export function buildBackendSpawnSpec(options: {
  execPath: string;
  apiDistPath: string;
  workingDir: string;
  port?: number;
  host?: string;
  baseEnv?: NodeJS.ProcessEnv;
}): BackendSpawnSpec {
  const port = options.port ?? 4000;
  const host = options.host ?? '127.0.0.1';
  const baseEnv = options.baseEnv ?? process.env;

  return {
    command: options.execPath,
    args: [options.apiDistPath],
    cwd: options.workingDir,
    env: {
      ...baseEnv,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(port),
      HOST: baseEnv.HOST || host,
      TRINEX_PARENT_PID: String(process.pid)
    },
    windowsHide: true
  };
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\r\n\0\x00-\x1f]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isTrustedMediaOrigin(
  rawUrl: string | undefined | null,
  options: {
    devServerUrl: string;
    prodHtmlPath: string;
    extraTrustedOrigins?: string[];
  }
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol === 'file:') {
      const targetPath = path.resolve(fileURLToPath(parsed));
      const expectedPath = path.resolve(options.prodHtmlPath);
      if (process.platform === 'win32') {
        return targetPath.toLowerCase() === expectedPath.toLowerCase();
      }
      return targetPath === expectedPath;
    }

    const devOrigin = new URL(options.devServerUrl).origin;
    if (parsed.origin === devOrigin) {
      return true;
    }

    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      (parsed.port === '5173' || parsed.port === '4173' || parsed.port === '3000')
    ) {
      return true;
    }

    if (options.extraTrustedOrigins?.length) {
      return options.extraTrustedOrigins.includes(parsed.origin);
    }

    return false;
  } catch {
    return false;
  }
}
