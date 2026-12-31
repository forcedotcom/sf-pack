/*
 * Root hooks for the real-org e2e suite (loaded via test/e2e/.mocharc.json "file").
 * Run with: yarn test:e2e   (builds first; org = SF_PACK_E2E_ORG, default sf-pack)
 *
 * ORG SIDE EFFECTS - the suites do these for real:
 *   - insert ContentVersions, then delete their ContentDocuments
 *   - delete the running user's Developer Console workspaces (IDEWorkspace)
 *   - run all local Apex tests (LeadTest, SfPackCoverageTest) twice, which uses the DailyAsyncApexTests limit
 *   - delete ApexCodeCoverageAggregate rows (all of them; Salesforce re-derives them)
 *   - admin user unmask only touches users whose Email ends in .invalid (none expected)
 *   - deploy test/force-app first, without a sync check (the e2e org is disposable; local files win)
 */
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { e2eConn, e2eOrg, ORG_ALIAS, repoRoot } from './helpers/cli.js';
import { deployTestMetadata } from './helpers/org-setup.js';

async function newestMtime(dir: string): Promise<number> {
  let newest = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) {
      const stat = await fs.stat(path.join(entry.parentPath, entry.name));
      newest = Math.max(newest, stat.mtimeMs);
    }
  }
  return newest;
}

before('e2e org preflight', async function () {
  this.timeout(30 * 60_000);

  const [srcTime, libTime] = await Promise.all([
    newestMtime(path.join(repoRoot, 'src')),
    newestMtime(path.join(repoRoot, 'lib')).catch(() => 0),
  ]);
  if (libTime < srcTime) {
    throw new Error('lib/ is older than src/: run `yarn build` (yarn test:e2e does this for you).');
  }

  const org = await e2eOrg();
  await org.refreshAuth();

  // eslint-disable-next-line no-console
  console.log(deployTestMetadata() ? `*** deployed test/force-app to ${ORG_ALIAS}` : '*** deploy skipped (SF_PACK_E2E_DEPLOY=skip)');

  const conn = await e2eConn();

  const count = async (soql: string, tooling = false): Promise<number> =>
    (await (tooling ? conn.tooling : conn).query(soql)).totalSize;
  const missing: string[] = [];
  if ((await count("SELECT Id FROM ApexClass WHERE Name = 'LeadTest'")) === 0) {
    missing.push('ApexClass LeadTest');
  }
  if ((await count("SELECT Id FROM ApexClass WHERE Name = 'SfPackCoverage'")) === 0) {
    missing.push('ApexClass SfPackCoverage');
  }
  if ((await count("SELECT Id FROM PermissionSet WHERE Name = 'SfPack_LeadTest'")) === 0) {
    missing.push('PermissionSet SfPack_LeadTest');
  }
  if ((await count("SELECT Id FROM ValidationRule WHERE ValidationName = 'SfPack_Never_Block'", true)) === 0) {
    missing.push('ValidationRule Lead.SfPack_Never_Block');
  }
  if (missing.length) {
    throw new Error(
      `The e2e org (${ORG_ALIAS}) is missing test metadata after the deploy: ${missing.join(', ')}. ` +
        'Check the deploy in the org (Setup > Deployment Status).'
    );
  }
  // eslint-disable-next-line no-console
  console.log(`*** e2e suite using org ${ORG_ALIAS} (${org.getUsername() ?? ''})`);
});
