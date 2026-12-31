/*
 * Deploys test/force-app to the e2e org before the suites run, without a sync check: the e2e org is disposable
 * (i.e. a new sandbox made just for these tests), so it is out of sync by definition and the local files always win.
 * The test records (Account, ContentVersion, IDEWorkspace) are created and cleaned up by the suites themselves.
 * SF_PACK_E2E_DEPLOY=skip skips the deploy (faster reruns against an org that already has the metadata).
 */
import { spawnSync } from 'node:child_process';
import { ORG_ALIAS, repoRoot } from './cli.js';

/** Deploys test/force-app; returns false when skipped. Throws with the sf message on a failure. */
export function deployTestMetadata(): boolean {
  if (process.env.SF_PACK_E2E_DEPLOY === 'skip') {
    return false;
  }
  // The alias goes into a shell command line
  if (!/^[\w.@+-]+$/.test(ORG_ALIAS)) {
    throw new Error(`SF_PACK_E2E_ORG (${ORG_ALIAS}) must be a plain alias or username`);
  }
  const args = `project deploy start --source-dir test/force-app -o ${ORG_ALIAS} --wait 30 --json`;
  const proc = spawnSync(`sf ${args}`, {
    cwd: repoRoot,
    shell: true,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, SF_DISABLE_TELEMETRY: 'true', SF_AUTOUPDATE_DISABLE: 'true', FORCE_COLOR: '0' },
  });
  const stdout = proc.stdout ?? '';
  let json: { status?: number; message?: string } | undefined;
  try {
    json = JSON.parse(stdout.slice(stdout.indexOf('{'))) as typeof json;
  } catch {
    // not JSON - reported below
  }
  if (proc.status !== 0 || json?.status !== 0) {
    throw new Error(`sf ${args} failed (exit ${proc.status ?? -1}): ${json?.message ?? (stdout || proc.stderr || '').slice(0, 4000)}`);
  }
  return true;
}
