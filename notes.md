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

### Why an org is needed
Many tests in `test/helpers` (for example `sf-client`, `sf-query`, `sf-tasks` and `sf-permissions`) call a real Salesforce org.
They query metadata, run anonymous Apex, queue Apex tests and read code coverage.
Without an org these tests are **skipped**, so a green run does not prove that the org-facing code works.
Use a disposable org that you own, never a shared or production org.

### Getting a free org: Trailhead Playground
A Trailhead Playground is a free Developer Edition org that is tied to your Trailhead account.

1. Sign in at https://trailhead.salesforce.com and open **Hands-On Orgs** from your profile menu.
2. Click **Create Playground**. This takes a few minutes.
3. Launch the playground. Then open the App Launcher and search for **Get Your Login Credentials** to see the username and to reset the password.
4. Authorize it with the SF CLI:
   ```sh
   sf org login web --alias sf-pack-test
   ```
   If you get "user not found", use `--instance-url https://<your-playground-domain>.my.salesforce.com`.

### Enabling org tests
Org tests run only when `Setup.username` is set.
Set it in `test/ignore-before.test.ts`.
`.gitignore` already ignores that file (`test/*ignore*.test.ts`). **Do not commit it.**

```ts
// DO NOT COMMIT THIS TEST
import Setup from './helpers/setup.js';

before(async function () {
  Setup.username = 'your.user@your-org.com'; // username or alias of your authorized org
  /* eslint-disable no-console */
  console.log(`*** SET ORG_USERNAME = ${Setup.username}`);
});
```

To go back to running without an org, delete the file or clear `Setup.username`.

### Deploying the Apex test classes
The Apex tests need at least one test class in the org.
Deploy the classes in `test/force-app` once:

```sh
sf project deploy start --source-dir test/force-app/main/default/classes --target-org your.user@your-org.com
```

Or deploy them automatically before every test run from the same `before` hook:

```ts
// DO NOT COMMIT THIS TEST
import { execFileSync } from 'node:child_process';
import Setup from './helpers/setup.js';

before(async function () {
  this.timeout(600_000); // deploys can take a while
  Setup.username = 'your.user@your-org.com'; // username or alias of your authorized org
  /* eslint-disable no-console */
  console.log(`*** SET ORG_USERNAME = ${Setup.username}`);

  console.log('*** Deploying Apex test classes...');
  execFileSync(
    'sf',
    ['project', 'deploy', 'start', '--source-dir', 'test/force-app/main/default/classes', '--target-org', Setup.username, '--wait', '10'],
    // sf is a .cmd shim on Windows, which Node can only launch through a shell
    { stdio: 'inherit', shell: process.platform === 'win32' }
  );
});
```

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
