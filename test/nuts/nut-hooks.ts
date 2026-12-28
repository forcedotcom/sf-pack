/*
 * Root hooks for the NUTs (non-unit "integration" tests). Load with: mocha --file test/nuts/nut-hooks.ts
 * This file is intentionally NOT named *.test.ts so unit-test runs never load it.
 *
 * Org selection (first match wins):
 *   1. Bring-your-own org: Setup.username already set (from SF_PACK_TEST_USERNAME). Nothing is created or deployed;
 *      deploy test/force-app yourself.
 *   2. No TESTKIT_HUB_USERNAME / TESTKIT_AUTH_URL / TESTKIT_JWT_KEY: warn and skip every NUT (pending, exit 0).
 *   3. Otherwise create a 1 day scratch org via the testkit, deploy test/force-app and set Setup.username.
 *
 * Home directory note: TestSession.create() points process.env.HOME and USERPROFILE at a temp session dir
 * (it does not stub os.homedir directly) and writes the hub + scratch org auth files to <session>/.sfdx.
 * @salesforce/core resolves its state dir lazily from os.homedir() (Global.SFDX_DIR), which reads those env vars,
 * so the in-process Org.create({ aliasOrUsername }) used by Setup.org() finds the scratch org auth. We still clear the
 * StateAggregator/ConfigAggregator singletons after creating the session so nothing cached from the real home dir
 * is reused, and we pass the scratch org *username* (not an alias) to Setup.
 */
import path from 'node:path';
import { ConfigAggregator, StateAggregator } from '@salesforce/core';
import { execCmd, TestSession } from '@salesforce/cli-plugins-testkit';
import Setup from '../helpers/setup.js';

let session: TestSession | undefined;

before('NUT org setup', async function () {
  this.timeout(1_800_000);

  if (Setup.username) {
    // eslint-disable-next-line no-console
    console.log(`*** NUTs using existing org: ${Setup.username}`);
    return;
  }

  if (!process.env.TESTKIT_HUB_USERNAME && !process.env.TESTKIT_AUTH_URL && !process.env.TESTKIT_JWT_KEY) {
    // eslint-disable-next-line no-console
    console.warn(
      '*** NUTs skipped: set SF_PACK_TEST_USERNAME (existing org) or TESTKIT_HUB_USERNAME / TESTKIT_AUTH_URL / TESTKIT_JWT_KEY (Dev Hub) to run them.'
    );
    this.skip();
    return;
  }

  const alias = 'sfpacknut';
  session = await TestSession.create({
    devhubAuthStrategy: 'AUTO',
    scratchOrgs: [
      {
        config: path.resolve('config', 'project-scratch-def.json'),
        alias,
        setDefault: true,
        duration: 1,
      },
    ],
  });

  // The session switched HOME/USERPROFILE; drop cached state that may point at the real home dir.
  StateAggregator.clearInstance();
  await ConfigAggregator.clearInstance();

  execCmd(`project deploy start --source-dir test/force-app --target-org ${alias} --wait 30`, {
    ensureExitCode: 0,
    cli: 'sf',
  });

  const org = session.orgs.get(alias);
  Setup.username = org?.username ?? alias;
  // eslint-disable-next-line no-console
  console.log(`*** NUTs using scratch org: ${Setup.username}`);
});

after('NUT org teardown', async function () {
  this.timeout(600_000);
  await session?.clean();
});
