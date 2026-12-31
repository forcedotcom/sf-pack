# Developer Notes

- [Updating packages](#updating-packages)
- [Running tests](#running-tests)
- [Testing against an org](#testing-against-an-org)
- [Generating the README](#generating-the-readme)
- [Troubleshooting](#troubleshooting)

## Updating packages

Clean reinstall:

```sh
rm -rf node_modules
rm yarn.lock
yarn install
```

Interactive upgrade to the latest versions:

```sh
yarn upgrade-interactive --latest
```

## Running tests

```sh
yarn test:cover
```

## Testing against an org

### Unit tests need no org
`yarn test` (and `yarn test:only`) runs `test/**/*.test.ts` without any Salesforce org or network access.
The org is mocked by `test/helpers/mock-org.ts`.

Use `MockTestContext`, not `TestContext` from `@salesforce/core/testSetup`.
`TestContext` stubs the keychain with a fake encryption key and `@salesforce/core` caches that key process-wide.
Without the reset done by `MockTestContext.restore()` the fake key leaks into later tests and they fail with `AuthDecryptError`.

#### Adding a mocked org test

```ts
import { expect } from 'chai';
import { Org } from '@salesforce/core';
import { RestAction } from '../../src/helpers/utils.js';
import { MockOrg, MockTestContext } from './mock-org.js';

describe('my helper', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let org: Org;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    org = await mockOrg.init(); // stubs auth, SOQL, HTTP and sleep
  });

  it('reads accounts', async () => {
    mockOrg.onQuery(/FROM Account/, [{ Id: '001000000000001', Name: 'Acme' }]); // SOQL (add { tooling: true } for the Tooling API)
    mockOrg.onRest(RestAction.GET, /\/limits\//, { DailyApiRequests: { Max: 100, Remaining: 90 } }); // REST calls
    // ... call the code under test with `org`, then assert on the results,
    // mockOrg.soql (SOQL sent) and mockOrg.restCalls (REST calls made)
    expect(org).to.not.be.undefined;
  });
});
```

Any SOQL or REST call that has no matching route fails the test with an "unmocked" error.

#### Adding a command test

`test/helpers/command-test.ts` runs a command in-process (`Cmd.run(argv, repoRoot)`) with the mocked org and captures its output.
See `test/commands/apex/coverage/execute.test.ts` for a full example.

```ts
import { expect } from 'chai';
import Execute from '../../../../src/commands/apex/coverage/execute.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';

describe('my command', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  it('logs and exits cleanly', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    // runCommand adds --target-org for you
    const { logs, warnings, exitCode } = await runCommand(Execute, ['-w', '0'], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Apex Tests Queued');
  });
});
```

`runCommand` returns `{ logs, warnings, exitCode, json, tables, error, uxStubs, cmdStubs }`.
Command errors do not throw: `CommandBase` turns them into a warning and `exitCode` 1.
`process.exitCode` is restored after each run.

### Integration tests (NUTs) against a scratch org
The real-org tests live in `test/nuts/**/*.nut.ts` and use `@salesforce/cli-plugins-testkit`.
They are separate from the unit tests; `yarn test` never runs them.
`test/nuts/nut-hooks.ts` creates a one-day scratch org from `config/project-scratch-def.json`, deploys `test/force-app` and deletes the org afterward.
If no org source is configured every NUT is reported as pending and the run exits 0.

You need a Dev Hub:

```sh
sf org login web --set-default-dev-hub --alias devhub
TESTKIT_HUB_USERNAME=devhub yarn test:nuts
```

Other useful environment variables:

- `TESTKIT_AUTH_URL` - SFDX auth URL of the Dev Hub (used in CI; `sf org display --verbose --target-org devhub` shows it)
- `TESTKIT_JWT_KEY`, `TESTKIT_JWT_CLIENT_ID`, `TESTKIT_HUB_INSTANCE_URL` - JWT login to the Dev Hub
- `TESTKIT_SAVE_ARTIFACTS=true` - keep the session folder and the scratch org after the run so you can inspect them
- `TESTKIT_ENABLE_ZIP=true` - zip the session folder

### Bring your own org
To run the NUTs against an org you already own instead of a scratch org, set `SF_PACK_TEST_USERNAME` to its username or alias.
The hooks then create and deploy nothing, so deploy the test metadata yourself first:

```sh
sf project deploy start --source-dir test/force-app --target-org your.user@your-org.com
SF_PACK_TEST_USERNAME=your.user@your-org.com yarn test:nuts
```

Use a disposable org that you own, never a shared or production org. The NUTs create and delete Account records and upload a file.
`test/ignore-before.test.ts` (the old way of setting `Setup.username`) is no longer needed and can be deleted.

### End-to-end command tests (test/e2e) against your own org
`yarn test:e2e` builds, then runs every command through the built CLI (`node bin/run.js <command> --target-org <org> --json`)
in a child process and checks the exit code and the `--json` result. It uses the org alias `sf-pack` by default; set
`SF_PACK_E2E_ORG` to use another authorized org. The suites live in `test/e2e/*.e2e.ts`, use their own mocha config
(`test/e2e/.mocharc.json`, no network guard, no c8), and never run as part of `yarn test` or `yarn test:nuts`.

Before any test runs, the preflight hook (`test/e2e/hooks.ts`) deploys `test/force-app` to the org with no sync check:
the local files always win. The e2e org is meant to be disposable, i.e. a new sandbox created just for these tests,
so it is out of sync by definition. The suites create and clean up their own records. `SF_PACK_E2E_DEPLOY=skip` skips
the deploy for faster reruns against an org that already has the metadata.

```sh
yarn test:e2e
SF_PACK_E2E_DEPLOY=skip yarn test:e2e
```

Each suite works in its own temp project under `test/tmp/e2e/<suite>` (removed afterwards), so `apex scaffold` and
`schema profile retrieve` never write into `test/force-app`. **The suite changes the org for real**:
it inserts and then deletes ContentVersions, deletes the running user's Developer Console workspaces, runs all local Apex
tests twice (DailyAsyncApexTests limit), and deletes all ApexCodeCoverageAggregate rows (Salesforce re-derives them at once, with new ids). Use a disposable org.

### Getting a free org
A Trailhead Playground cannot be a Dev Hub, so it cannot create scratch orgs.
It can still be used as a bring-your-own org: create it under **Hands-On Orgs** at https://trailhead.salesforce.com and authorize it with `sf org login web --alias sf-pack-test`.
For scratch orgs, sign up for a free Developer Edition org at https://developer.salesforce.com/signup and enable **Dev Hub** under Setup > Development > Dev Hub.

> **Note:** `SfQuery.getApexTestClasses` counts a class only if it has at least one `@IsTest` method.
> A `@TestSetup` method alone is not enough.

## Generating the README

```sh
yarn readme
```

## Troubleshooting

### `MissingMessageError` when running a command

```text
(node:7328) [MissingMessageError] Warning: MissingMessageError
module: @oclif/core@4.2.2
task: findCommand (api:file)
plugin: @salesforce/sf-pack
code: MissingMessageError
message: Missing message sf-pack:recordsFlagDescription for locale en_US.
```

**Fix:** rebuild so the compiled messages are up to date:

```sh
yarn build
```
