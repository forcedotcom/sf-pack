import { expect } from 'chai';
import { Org } from '@salesforce/core';
import { SfQuery, SfCodeCoverage } from '../../../src/helpers/sf-query.js';
import Setup from '../../helpers/setup.js';

// Real-org ports of the sf-query unit tests. Needs test/force-app deployed (LeadTest, validation rule, report folder).
describe('sf-query NUTs', () => {
  let org: Org;
  before(async function () {
    org = await Setup.org();
    if (!org) {
      this.skip();
    }
  });

  it('getApexTestClasses finds LeadTest', async () => {
    const classes = (await SfQuery.getApexTestClasses(org))!;
    expect(classes.map((c) => c.name)).to.include('LeadTest');
  });

  it('getApexTestClasses returns nothing for other namespaces', async () => {
    const classes = await SfQuery.getApexTestClasses(org, ['ltngsharing', 'SDOC']);
    expect(classes).to.be.an('array').with.length(0);
  });

  it('getCodeCoverage returns a coverage object', async () => {
    const coverage = (await SfQuery.getCodeCoverage(org))!;
    coverage.calculateCodeCoverage();
    expect(coverage).to.be.instanceOf(SfCodeCoverage);
    expect(coverage.codeCoverage).to.be.an('array');
    // A fresh org may have no coverage yet - just check the totals are consistent
    if (coverage.codeCoveragePercent > 0) {
      expect(coverage.codeCoverage.length).to.be.greaterThan(0);
      expect(coverage.totalCoveredLines).to.be.greaterThan(0);
    } else {
      expect(coverage.totalCoveredLines).to.equal(0);
    }
  });

  it('getCustomApplications returns apps', async () => {
    const apps = await SfQuery.getCustomApplications(org);
    expect(apps).to.be.an('array').with.length.greaterThan(0);
  });

  it('getSetupEntityTypes returns types', async () => {
    const types = await SfQuery.getSetupEntityTypes(org);
    expect(types).to.be.an('array').with.length.greaterThan(0);
  });

  it('getFolders includes the SfPack report folder', async () => {
    const folders = (await SfQuery.getFolders(org))!;
    expect(folders).to.be.an('array').with.length.greaterThan(0);
    expect(folders.map((f) => f.developerName)).to.include('SfPack_Reports');
  });

  it('getPermissions includes the SfPack_LeadTest permission set', async () => {
    const permissions = (await SfQuery.getPermissions(org))!;
    expect(permissions.size).to.be.greaterThan(0);
    expect([...permissions.values()].map((p) => p.name)).to.include('SfPack_LeadTest');
  });

  it('getObjectPermissions / getFieldPermissions (Account)', async () => {
    const objectPermissions = await SfQuery.getObjectPermissions(org, 'Account');
    expect(objectPermissions).to.be.an('array').with.length.greaterThan(0);
    const fieldPermissions = await SfQuery.getFieldPermissions(org, 'Account');
    expect(fieldPermissions).to.be.an('array').with.length.greaterThan(0);
  });

  it('getSetupEntityAccessForTypes(ApexClass) returns access rows', async () => {
    // SfPack_LeadTest grants ApexClass access to LeadTest
    const access = await SfQuery.getSetupEntityAccessForTypes(org, ['ApexClass']);
    expect(access).to.be.an('array').with.length.greaterThan(0);
  });

  it('waitForApexTests yields numeric counts', async () => {
    for await (const result of SfQuery.waitForApexTests(org, null, 1)) {
      expect(result).to.be.a('number');
    }
  });

  it('getValidationRules finds SfPack_Never_Block (with logic)', async () => {
    const rules = (await SfQuery.getValidationRules(org))!;
    expect(rules).to.be.an('array').with.length.greaterThan(0);
    const withLogic = (await SfQuery.getValidationRules(org, true))!;
    expect(withLogic.length).to.equal(rules.length);
    expect(withLogic.some((r) => r.errorConditionFormula?.includes('SFPACK_BLOCK'))).to.be.true;
  });
});
