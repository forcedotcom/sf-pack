/*
 * Real-org end-to-end helpers: run the BUILT CLI (bin/run.js) in a child process against an authorized org.
 * The org alias/username comes from SF_PACK_E2E_ORG (default: sf-pack).
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Connection, Org } from '@salesforce/core';

export const ORG_ALIAS = process.env.SF_PACK_E2E_ORG ?? 'sf-pack';
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const e2eTmpRoot = path.join(repoRoot, 'test', 'tmp', 'e2e');
const binRun = path.join(repoRoot, 'bin', 'run.js');

/** The --json envelope sf-plugins-core prints */
export type JsonEnvelope<T> = {
  status: number;
  result?: T;
  name?: string;
  message?: string;
  warnings?: string[];
};

export type CliResult<T> = {
  /** process exit code */
  status: number;
  /** parsed stdout when --json was used (undefined if stdout was not JSON) */
  json?: JsonEnvelope<T>;
  stdout: string;
  stderr: string;
};

export type CliOptions = {
  /** working directory (default: repo root) */
  cwd?: string;
  /** add `--target-org <ORG_ALIAS>` (default true; pass false for the delta commands) */
  org?: boolean;
  /** add --json and parse stdout (default true) */
  json?: boolean;
};

/**
 * Runs `node bin/run.js <args...>`, e.g. sfPack(['api', 'query', '-q', 'SELECT Id FROM Account']).
 * Never throws on a non-zero exit - assert on `status` / `json`.
 */
export function sfPack<T = any>(args: string[], options: CliOptions = {}): CliResult<T> {
  const argv = [...args];
  if (options.org ?? true) {
    argv.push('--target-org', ORG_ALIAS);
  }
  const json = options.json ?? true;
  if (json) {
    argv.push('--json');
  }
  const proc = spawnSync(process.execPath, [binRun, ...argv], {
    cwd: options.cwd ?? repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, SF_DISABLE_TELEMETRY: 'true', SF_AUTOUPDATE_DISABLE: 'true', FORCE_COLOR: '0' },
  });
  const result: CliResult<T> = { status: proc.status ?? -1, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
  if (json) {
    try {
      result.json = JSON.parse(result.stdout) as JsonEnvelope<T>;
    } catch {
      // not JSON - json stays undefined and describeRun shows stdout
    }
  }
  return result;
}

/** A readable description of a CLI run, for assertion messages */
export function describeRun(run: CliResult<unknown>): string {
  return `status=${run.status}\nstdout=${run.stdout.slice(0, 4000)}\nstderr=${run.stderr.slice(0, 4000)}`;
}

let cachedOrg: Org | undefined;

/** The e2e org (in-process, for setup / assertions / cleanup) */
export async function e2eOrg(): Promise<Org> {
  cachedOrg ??= await Org.create({ aliasOrUsername: ORG_ALIAS });
  return cachedOrg;
}

export async function e2eConn(): Promise<Connection> {
  return (await e2eOrg()).getConnection();
}

/** The org username, which is what {ORG} in report paths resolves to */
export async function e2eUsername(): Promise<string> {
  return (await e2eOrg()).getUsername() as string;
}

/**
 * Creates an empty folder test/tmp/e2e/<suite> holding a minimal sfdx project (default package dir force-app),
 * so commands that write into the default package dir (apex scaffold, schema profile retrieve) never touch
 * the tracked test/force-app. Run commands with `cwd` set to it so reports land there too. Returns the folder.
 */
export async function tempProject(suite: string): Promise<string> {
  const dir = path.join(e2eTmpRoot, suite);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(path.join(dir, 'force-app', 'main', 'default'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'sfdx-project.json'),
    JSON.stringify(
      {
        packageDirectories: [{ path: 'force-app', default: true }],
        namespace: '',
        sfdcLoginUrl: 'https://login.salesforce.com',
        sourceApiVersion: '60.0',
      },
      null,
      2
    )
  );
  return dir;
}

export async function removeTempProject(suite: string): Promise<void> {
  await fs.rm(path.join(e2eTmpRoot, suite), { recursive: true, force: true });
}

export async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
