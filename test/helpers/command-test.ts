import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Config } from '@oclif/core';
import { stubSfCommandUx, stubUx } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../src/helpers/command-base.js';
import { MockOrg, MockTestContext } from './mock-org.js';

// In-process command runner for unit tests.
//
// Usage:
//   const $$ = new MockTestContext();
//   let mockOrg: MockOrg;
//   beforeEach(async () => { mockOrg = new MockOrg($$); await mockOrg.init(); });
//
//   it('works', async () => {
//     mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
//     const { logs, warnings, exitCode } = await runCommand(Execute, ['-w', '0'], $$, mockOrg);
//     expect(logs).to.include('Apex Tests Queued');
//   });
//
// - Adds `--target-org <mockOrg.testData.username>` unless argv already has -u / --target-org / --username.
//   Omit mockOrg to run a command that has no org flag.
// - CommandBase.run() turns errors into a warning plus exitCode 1. If Cmd.run() itself throws
//   (e.g. flag parse errors) the error is returned as `error`.
// - logs/warnings/json/tables are in chronological order across the Ux and SfCommand stubs.
// - runCommand may be called more than once per test: the previous call's stubs are restored first
//   (their recorded calls stay readable on the earlier result).
// - `process.exitCode` is restored afterwards, so tests don't leak a failing exit code to mocha.
export type CommandResult = {
  /** Everything logged via this.UX.log / this.log (one entry per call, args joined by a space) */
  logs: string[];
  /** Every warning (this.warn / this.UX.warn) as text. Command errors show up here. */
  warnings: string[];
  /** process.exitCode as set by the command (0 ok, 1 error) */
  exitCode: number | undefined;
  /** Objects passed to styledJSON / logJson */
  json: unknown[];
  /** Options passed to table() */
  tables: unknown[];
  /** Error thrown out of run() (i.e. not handled by CommandBase) */
  error?: Error;
  /** The raw stubs, for any other assertion (styledHeader, url, info, ...) */
  uxStubs: ReturnType<typeof stubUx>;
  cmdStubs: ReturnType<typeof stubSfCommandUx>;
};

type CommandClass = { run: (argv?: string[], opts?: any) => Promise<unknown> };

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Note: '-o' is deliberately NOT here. On CommandBase commands -o is --target-org, but the delta commands use -o for
// --options, so treating it as an org flag would wrongly skip adding --target-org (and no test passes -o with a mockOrg).
// Pass '--target-org' explicitly if you want -o semantics.
const orgFlags = ['-u', '--target-org', '--username'];

type AnyStub = { restore?: () => void; getCalls: () => unknown[] };
// callId is set on every sinon spy call but missing from the typings
type Call = { callId: number; args: any[] };
// Stubs from the previous runCommand per sandbox, restored before re-stubbing so a test can call runCommand repeatedly.
const activeStubs = new WeakMap<object, AnyStub[]>();

const restorePrevious = (sandbox: object): void => {
  for (const stub of activeStubs.get(sandbox) ?? []) {
    stub.restore?.();
  }
  activeStubs.delete(sandbox);
};

// Calls from several stubs in chronological order (sinon callIds are globally increasing)
const chronological = (...stubs: AnyStub[]): any[][] =>
  stubs
    .flatMap((s) => s.getCalls() as Call[])
    .sort((a, b) => a.callId - b.callId)
    .map((c) => c.args);

// eslint-disable-next-line @typescript-eslint/no-base-to-string -- default stringification is intended for log args
const asText = (args: unknown[]): string => args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
const warnText = (w: unknown): string => (typeof w === 'string' ? w : ((w as any)?.message ?? JSON.stringify(w)));

export async function runCommand(
  Cmd: CommandClass,
  argv: string[],
  $$: MockTestContext,
  mockOrg?: MockOrg
): Promise<CommandResult> {
  // CommandBase caches its Ux instance statically; drop it so each run gets a fresh one.
  // Fail loudly if the private field is renamed, otherwise stale Ux instances would silently leak between runs.
  if (!('uxInst' in CommandBase)) {
    throw new Error('command-test: CommandBase.uxInst no longer exists - update runCommand to reset the new Ux cache');
  }
  (CommandBase as any).uxInst = undefined;
  // A second runCommand in the same test: restore the stubs of the first so they can be re-created
  restorePrevious($$.SANDBOX);
  const uxStubs = stubUx($$.SANDBOX);
  const cmdStubs = stubSfCommandUx($$.SANDBOX);
  activeStubs.set($$.SANDBOX, [...Object.values(uxStubs), ...Object.values(cmdStubs)] as unknown as AnyStub[]);

  const args = [...argv];
  if (mockOrg && !args.some((a) => orgFlags.includes(a) || a.startsWith('--target-org='))) {
    args.push('--target-org', mockOrg.testData.username);
  }

  const savedExitCode = process.exitCode;
  process.exitCode = undefined;
  let error: Error | undefined;
  try {
    await Cmd.run(args, repoRoot);
  } catch (err) {
    error = err as Error;
  }
  const exitCode = process.exitCode as number | undefined;
  process.exitCode = savedExitCode;
  (CommandBase as any).uxInst = undefined;

  return {
    logs: chronological(uxStubs.log, cmdStubs.log).map(asText),
    warnings: chronological(uxStubs.warn, cmdStubs.warn).map((a) => warnText(a[0])),
    exitCode,
    json: chronological(uxStubs.styledJSON, cmdStubs.logJson, cmdStubs.styledJSON).map((a) => a[0]),
    tables: chronological(uxStubs.table, cmdStubs.table).map((a) => a[0]),
    error,
    uxStubs,
    cmdStubs,
  };
}

/** Loads an oclif Config for the repo (for tests that need `new Cmd(argv, config)` directly). */
export const loadRepoConfig = (): Promise<Config> => Config.load(repoRoot);
