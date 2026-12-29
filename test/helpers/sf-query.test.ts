import { expect } from 'chai';
import { Lifecycle, Org } from '@salesforce/core';
import {
  SfQuery,
  SfCodeCoverage,
  SfEntity,
  SfPermissionSet,
  SfCodeCoverageItem,
  SfValidationRule,
  SfFolder,
  SfObjectPermission,
  SfFieldPermission,
  SfSetupEntityAccess,
} from '../../src/helpers/sf-query.js';
import { MockOrg, MockTestContext } from './mock-org.js';

describe('sf-query Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let org: Org;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    org = await mockOrg.init();
  });

  describe('getApexTestClasses Tests', () => {
    const testMethod = { name: 'works', annotations: [{ name: 'IsTest' }] };
    const apexClasses = [
      { Id: '01p000000000001', Name: 'AccountTest', SymbolTable: { methods: [testMethod] } },
      { Id: '01p000000000002', Name: 'AccountService', SymbolTable: { methods: [{ name: 'run', annotations: [] }] } },
      { Id: '01p000000000003', Name: 'NoSymbols', SymbolTable: null },
      {
        Id: '01p000000000004',
        Name: 'MixedTest',
        SymbolTable: { methods: [{ name: 'helper', annotations: [] }, testMethod] },
      },
    ];
    it('Can Handle Null', async function () {
      expect(await SfQuery.getApexTestClasses(null as unknown as Org)).to.be.null;
      expect(await SfQuery.getApexTestClasses(null as unknown as Org, null as unknown as string[] | undefined)).to.be.null;
      expect(await SfQuery.getApexTestClasses(null as unknown as Org, [''])).to.be.null;
    });
    it('Can get Test Classes', async function () {
      mockOrg.onQuery(/FROM ApexClass/, apexClasses, { tooling: true });
      const testClasses = await SfQuery.getApexTestClasses(org);
      expect(testClasses).to.be.instanceOf(Array);
      expect(testClasses!.map((c) => c.name)).to.deep.equal(['AccountTest', 'MixedTest']);
      expect(testClasses![0].id).to.equal('01p000000000001');
      expect(mockOrg.soql).to.deep.equal([
        "SELECT Id, Name, SymbolTable FROM ApexClass WHERE NamespacePrefix IN ('') ORDER BY Name ASC",
      ]);
    });
    it('Treats an empty namespace list like the default (no namespace prefix)', async function () {
      mockOrg.onQuery(/FROM ApexClass/, apexClasses, { tooling: true });
      await SfQuery.getApexTestClasses(org, []);
      await SfQuery.getApexTestClasses(org, null as unknown as string[] | undefined);
      const expected = "SELECT Id, Name, SymbolTable FROM ApexClass WHERE NamespacePrefix IN ('') ORDER BY Name ASC";
      expect(mockOrg.soql).to.deep.equal([expected, expected]);
    });
    it('Can handle methods without annotations', async function () {
      mockOrg.onQuery(
        /FROM ApexClass/,
        [
          { Id: '01p000000000001', Name: 'NoAnnotations', SymbolTable: { methods: [{ name: 'run' }] } },
          { Id: '01p000000000002', Name: 'GoodTest', SymbolTable: { methods: [{ name: 'run' }, testMethod] } },
        ],
        { tooling: true }
      );
      const testClasses = await SfQuery.getApexTestClasses(org);
      expect(testClasses!.map((c) => c.name)).to.deep.equal(['GoodTest']);
    });
    it('Can get classes with no Tests By Namespace', async function () {
      mockOrg.onQuery(/FROM ApexClass/, [], { tooling: true });
      const testClasses = await SfQuery.getApexTestClasses(org, ['ltngsharing', 'SDOC']);
      expect(testClasses).to.be.instanceOf(Array);
      expect(testClasses!.length).to.equal(0);
      expect(mockOrg.soql[0]).to.equal(
        "SELECT Id, Name, SymbolTable FROM ApexClass WHERE NamespacePrefix IN ('ltngsharing','SDOC') ORDER BY Name ASC"
      );
    });
  });

  describe('queryOrg Tests', () => {
    let warnings: string[];
    beforeEach(() => {
      warnings = [];
      $$.SANDBOX.stub(Lifecycle.getInstance(), 'emitWarning').callsFake((warning) => {
        warnings.push(warning);
        return Promise.resolve();
      });
    });

    it('returns the records without a warning when the query completes', async function () {
      mockOrg.onQuery(/FROM Account/, [{ Id: '1' }, { Id: '2' }]);
      const records = await SfQuery.queryOrg(org, 'SELECT Id FROM Account');
      expect(records.map((r) => r.Id)).to.deep.equal(['1', '2']);
      expect(warnings).to.deep.equal([]);
    });
    it('returns the fetched records and warns when maxFetch truncates the result (done: false)', async function () {
      const query = $$.SANDBOX.stub(org.getConnection(), 'query').resolves({
        done: false,
        totalSize: 120_000,
        records: [{ Id: '1' }, { Id: '2' }, { Id: '3' }],
      });
      const records = await SfQuery.queryOrg(org, 'SELECT Id FROM Account', false, true);
      expect(records.map((r) => r.Id)).to.deep.equal(['1', '2', '3']);
      expect(query.firstCall.args[1]).to.deep.equal({ autoFetch: true, maxFetch: 50_000, scanAll: true });
      expect(warnings.length).to.equal(1);
      expect(warnings[0]).to.contain('3 of 120000');
    });
    it('warns when totalSize exceeds the returned records even if done is true', async function () {
      $$.SANDBOX.stub(org.getConnection().tooling, 'query').resolves({
        done: true,
        totalSize: 5,
        records: [{ Id: '1' }],
      });
      const records = await SfQuery.queryOrg(org, 'SELECT Id FROM ApexClass', true);
      expect(records.length).to.equal(1);
      expect(warnings.length).to.equal(1);
      expect(warnings[0]).to.contain('1 of 5');
    });
    it('fetches up to 50000 records and handles an empty result', async function () {
      const query = $$.SANDBOX.stub(org.getConnection(), 'query').resolves(undefined);
      expect(await SfQuery.queryOrg(org, 'SELECT Id FROM Account')).to.deep.equal([]);
      expect(query.firstCall.args[1]).to.deep.equal({ autoFetch: true, maxFetch: 50_000, scanAll: false });
      expect(warnings).to.deep.equal([]);
    });
  });

  describe('getCodeCoverage Tests', () => {
    it('Can Handle Null', async function () {
      expect(await SfQuery.getCodeCoverage(null as unknown as Org)).to.be.null;
    });
    it('Can get Code Coverage', async function () {
      mockOrg.onQuery(
        /FROM ApexCodeCoverageAggregate/,
        [
          {
            ApexClassOrTriggerId: '01p000000000001',
            ApexClassOrTrigger: { Name: 'AccountService' },
            Coverage: { coveredLines: [1, 2, 3], uncoveredLines: [4] },
          },
          {
            ApexClassOrTriggerId: '01p000000000002',
            ApexClassOrTrigger: { Name: 'LeadService' },
            Coverage: { coveredLines: [1], uncoveredLines: [2, 3, 4] },
          },
          { ApexClassOrTriggerId: '01p000000000003', ApexClassOrTrigger: null, Coverage: {} },
        ],
        { tooling: true }
      );
      const codeCoverage = await SfQuery.getCodeCoverage(org);
      codeCoverage!.calculateCodeCoverage();

      expect(codeCoverage).to.be.instanceOf(SfCodeCoverage);
      expect(codeCoverage!.codeCoverage.length).to.equal(3);
      expect(codeCoverage!.codeCoverage[0].name).to.equal('AccountService');
      expect(codeCoverage!.codeCoverage[2].name).to.be.undefined;
      expect(codeCoverage!.codeCoverage[2].coveredLines).to.deep.equal([]);
      expect(codeCoverage!.totalCoveredLines).to.equal(4);
      expect(codeCoverage!.totalUncoveredLines).to.equal(4);
      expect(codeCoverage!.codeCoveragePercent).to.equal(50);
      expect(mockOrg.soql[0]).to.equal(
        'SELECT ApexClassOrTrigger.Name,ApexClassOrTriggerId,NumLinesCovered,NumLinesUncovered,Coverage FROM ApexCodeCoverageAggregate ORDER BY ApexClassOrTrigger.Name ASC'
      );
    });
    it('Can get Code Coverage when Coverage is missing', async function () {
      mockOrg.onQuery(
        /FROM ApexCodeCoverageAggregate/,
        [{ ApexClassOrTriggerId: '01p000000000001', ApexClassOrTrigger: { Name: 'A' }, Coverage: null }, { ApexClassOrTriggerId: '01p000000000002' }],
        { tooling: true }
      );
      const codeCoverage = await SfQuery.getCodeCoverage(org);
      expect(codeCoverage!.codeCoverage.length).to.equal(2);
      expect(codeCoverage!.codeCoverage[0].coveredLines).to.deep.equal([]);
      expect(codeCoverage!.codeCoverage[1].uncoveredLines).to.deep.equal([]);
    });
    it('Can get Code Coverage with no records', async function () {
      mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });
      const codeCoverage = await SfQuery.getCodeCoverage(org);
      codeCoverage!.calculateCodeCoverage();
      expect(codeCoverage!.codeCoverage.length).to.equal(0);
      expect(codeCoverage!.totalCoveredLines).to.equal(0);
      expect(codeCoverage!.codeCoveragePercent).to.equal(0);
    });
    it('Can calculate empty Code Coverage', async function () {
      const codeCoverage = new SfCodeCoverage();
      expect(codeCoverage.calculateCodeCoverage()).to.be.undefined;
    });

    it('Can get Code Coverage Percent From Item', async function () {
      const codeCoverageItem = new SfCodeCoverageItem();
      codeCoverageItem.coveredLines = [1, 2, 3, 4, 5];
      codeCoverageItem.uncoveredLines = [6, 7, 8, 9];

      expect(codeCoverageItem.getCodeCoveragePercent()).to.be.closeTo(55.55, 0.01);
      expect(new SfCodeCoverageItem().getCodeCoveragePercent()).to.equal(0);
    });
  });

  describe('SfQuery Tests', () => {
    const customObjectType = 'Account';
    let testName = 'getCustomApplications';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getCustomApplications(null as unknown as Org)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM AppMenuItem/, [
          { Id: '0DS000000000001', ApplicationId: '06m000000000001', Label: 'Sales' },
          { Id: '0DS000000000002', ApplicationId: '06m000000000002', Label: 'Service' },
        ]);
        const results = await SfQuery.getCustomApplications(org);
        expect(results).to.be.instanceOf(Array<SfEntity>);
        expect(results!.map((r) => [r.id, r.name])).to.deep.equal([
          ['0DS000000000001', 'Sales'],
          ['0DS000000000002', 'Service'],
        ]);
        expect(mockOrg.soql).to.deep.equal(["SELECT Id, ApplicationId, Label FROM AppMenuItem WHERE Type='TabSet'"]);
      });
    });
    testName = 'getSetupEntityTypes';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getSetupEntityTypes(null as unknown as Org)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM SetupEntityAccess/, [
          { SetupEntityType: 'ApexClass' },
          { SetupEntityType: 'ApexPage' },
          { SetupEntityType: 'TabSet' },
        ]);
        const results = await SfQuery.getSetupEntityTypes(org);
        expect(results).to.deep.equal(['ApexClass', 'ApexPage', 'TabSet']);
        expect(mockOrg.soql).to.deep.equal(['SELECT SetupEntityType FROM SetupEntityAccess GROUP BY SetupEntityType']);
      });
    });
    testName = 'getFolders';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getFolders(null as unknown as Org)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM Folder/, [
          { Id: '00l000000000001', ParentId: null, Name: 'Reports', DeveloperName: 'Reports', Type: 'Report' },
          {
            Id: '00l000000000002',
            ParentId: '00l000000000001',
            Name: 'Sub Reports',
            DeveloperName: 'Sub_Reports',
            Type: 'Report',
          },
        ]);
        const results = await SfQuery.getFolders(org);
        expect(results!.length).to.equal(2);
        expect(results![0]).to.be.instanceOf(SfFolder);
        expect(results![1].parentId).to.equal('00l000000000001');
        expect(results![1].developerName).to.equal('Sub_Reports');
        expect(results![1].type).to.equal('Report');
        expect(results![1].name).to.equal('Sub Reports');
        expect(mockOrg.soql).to.deep.equal(['SELECT Id,ParentId,Name,DeveloperName,Type FROM Folder ORDER BY ParentId']);
      });
    });

    testName = 'getPermissions';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getPermissions(null as unknown as Org)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM PermissionSet/, [
          { Id: '0PS000000000001', Name: 'X00e000000000001', Profile: { Name: 'Admin' }, IsOwnedByProfile: true },
          { Id: '0PS000000000002', Name: 'Sales_Access', Profile: null, IsOwnedByProfile: false },
        ]);
        const results = await SfQuery.getPermissions(org);
        expect(results).to.be.instanceOf(Map<string, SfPermissionSet>);
        expect(results!.size).to.equal(2);
        expect(results!.get('0PS000000000001')!.profileName).to.equal('Admin');
        expect(results!.get('0PS000000000001')!.isOwnedByProfile).to.be.true;
        expect(results!.get('0PS000000000002')!.profileName).to.be.undefined;
        expect(results!.get('0PS000000000002')!.name).to.equal('Sales_Access');
        expect(mockOrg.soql).to.deep.equal([
          'SELECT Id,Name,Profile.Name,IsOwnedByProfile FROM PermissionSet ORDER BY Profile.Name, Name',
        ]);
      });
    });
    testName = 'getObjectPermissions';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getObjectPermissions(null as unknown as Org, null as unknown as string)).to.be.null;
        expect(await SfQuery.getObjectPermissions(org, '')).to.be.null;
        expect(await SfQuery.getObjectPermissions(org, null as unknown as string)).to.be.null;
        expect(mockOrg.soql.length).to.equal(0);
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM ObjectPermissions/, [
          {
            Id: '110000000000001',
            ParentId: '0PS000000000001',
            SobjectType: 'Account',
            PermissionsCreate: true,
            PermissionsDelete: false,
            PermissionsEdit: true,
            PermissionsModifyAllRecords: false,
            PermissionsRead: true,
            PermissionsViewAllRecords: true,
          },
        ]);
        const results = await SfQuery.getObjectPermissions(org, customObjectType);
        expect(results!.length).to.equal(1);
        const perm = results![0];
        expect(perm).to.be.instanceOf(SfObjectPermission);
        expect(perm.permissionType).to.equal('Object');
        expect(perm.parentId).to.equal('0PS000000000001');
        expect(perm.name).to.equal('Account');
        expect(perm.permissionsCreate).to.be.true;
        expect(perm.permissionsDelete).to.be.false;
        expect(perm.permissionsEdit).to.be.true;
        expect(perm.permissionsModifyAllRecords).to.be.false;
        expect(perm.permissionsRead).to.be.true;
        expect(perm.permissionsViewAllRecords).to.be.true;
        expect(mockOrg.soql[0]).to.equal(
          "SELECT Id,ParentId,PermissionsCreate,PermissionsDelete,PermissionsEdit,PermissionsModifyAllRecords,PermissionsRead,PermissionsViewAllRecords,SobjectType FROM ObjectPermissions WHERE SobjectType='Account' ORDER BY SobjectType"
        );
      });
    });
    testName = 'getObjectPermissions';
    describe(testName + ' select/read consistency', () => {
      it('Reads the same field name it selects', async function () {
        mockOrg.onQuery(/FROM ObjectPermissions/, (soql) => {
          // Answer using the field name from the SELECT, as Salesforce does
          const field = soql.match(/,(\w+) FROM ObjectPermissions/)![1];
          return [{ Id: '110000000000001', ParentId: '0PS000000000001', [field]: 'Account' }];
        });
        const results = await SfQuery.getObjectPermissions(org, 'Account');
        expect(results![0].name).to.equal('Account');
      });
    });
    testName = 'getFieldPermissions';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getFieldPermissions(null as unknown as Org, null as unknown as string)).to.be.null;
        expect(await SfQuery.getFieldPermissions(org, '')).to.be.null;
        expect(mockOrg.soql.length).to.equal(0);
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM FieldPermissions/, [
          {
            Id: '01k000000000001',
            ParentId: '0PS000000000001',
            Field: 'Account.Name',
            PermissionsEdit: true,
            PermissionsRead: true,
          },
          {
            Id: '01k000000000002',
            ParentId: '0PS000000000002',
            Field: 'Account.Phone',
            PermissionsEdit: false,
            PermissionsRead: true,
          },
        ]);
        const results = await SfQuery.getFieldPermissions(org, customObjectType);
        expect(results!.length).to.equal(2);
        expect(results![0]).to.be.instanceOf(SfFieldPermission);
        expect(results![0].permissionType).to.equal('Field');
        expect(results![1].name).to.equal('Account.Phone');
        expect(results![1].permissionsEdit).to.be.false;
        expect(results![1].permissionsRead).to.be.true;
        expect(results![1].parentId).to.equal('0PS000000000002');
        expect(mockOrg.soql).to.deep.equal([
          "SELECT Id,ParentId,PermissionsEdit,PermissionsRead,Field FROM FieldPermissions WHERE SobjectType = 'Account' ORDER BY Field",
        ]);
      });
    });
    testName = 'getSetupEntityAccessForTypes';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getSetupEntityAccessForTypes(null as unknown as Org, [])).to.be.null;
        expect(await SfQuery.getSetupEntityAccessForTypes(org, [])).to.be.null;
        expect(await SfQuery.getSetupEntityAccessForTypes(org, null as unknown as string[])).to.be.null;
        expect(mockOrg.soql.length).to.equal(0);
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM SetupEntityAccess/, [
          { SetupEntityId: '01p000000000001', SetupEntityType: 'ApexClass' },
          { SetupEntityId: '0DS000000000001', SetupEntityType: 'TabSet' },
        ]);
        const results = await SfQuery.getSetupEntityAccessForTypes(org, ['ApexClass', 'TabSet']);
        expect(results!.length).to.equal(2);
        expect(results![0]).to.be.instanceOf(SfSetupEntityAccess);
        expect(results![0].setupEntityId).to.equal('01p000000000001');
        expect(results![1].setupEntityType).to.equal('TabSet');
        expect(mockOrg.soql).to.deep.equal([
          "SELECT SetupEntityId,SetupEntityType FROM SetupEntityAccess WHERE SetupEntityType IN ('ApexClass','TabSet') GROUP BY SetupEntityId,SetupEntityType ORDER BY SetupEntityType",
        ]);
      });
    });
    testName = 'waitForApexTests';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        for await (const results of SfQuery.waitForApexTests(null as unknown as Org, null, null as unknown as number | undefined)) {
          if (results) {
            expect.fail();
          }
        }
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
        const counts: number[] = [];
        for await (const results of SfQuery.waitForApexTests(org, null, 1)) {
          expect(results).to.be.a('number');
          counts.push(results);
        }
        expect(counts).to.deep.equal([0]);
        expect(mockOrg.soql).to.deep.equal([
          "SELECT ApexClassId FROM ApexTestQueueItem WHERE Status NOT IN ('Completed', 'Failed', 'Aborted')",
        ]);
      });
      it('Can ' + testName + ' with a parent job and polls until the queue drains', async function () {
        const queueCounts = [3, 1, 0];
        mockOrg.onQuery(/FROM AsyncApexJob/, []);
        mockOrg.onQuery(/FROM ApexTestQueueItem/, () =>
          new Array<unknown>(queueCounts.shift()).fill({ ApexClassId: '01p000000000001' })
        );
        const counts: number[] = [];
        for await (const results of SfQuery.waitForApexTests(org, '707000000000001', 600)) {
          counts.push(results);
        }
        expect(counts).to.deep.equal([3, 1, 0]);
        expect(mockOrg.soql[0]).to.equal(
          "SELECT Id FROM AsyncApexJob WHERE Id = '707000000000001' AND Status IN ('Queued')"
        );
        expect(mockOrg.soql[1]).to.equal(
          "SELECT ApexClassId FROM ApexTestQueueItem WHERE Status NOT IN ('Completed', 'Failed', 'Aborted') AND ParentJobId = '707000000000001'"
        );
        expect(mockOrg.soql.length).to.equal(4);
      });
    });
    describe('waitForApexTests no limit / timeout', () => {
      it('Polls (and does not stall on NaN) with the default max wait', async function () {
        const queueCounts = [2, 1, 0];
        mockOrg.onQuery(/FROM ApexTestQueueItem/, () =>
          new Array<unknown>(queueCounts.shift()).fill({ ApexClassId: '01p000000000001' })
        );
        const counts: number[] = [];
        for await (const results of SfQuery.waitForApexTests(org, null)) {
          counts.push(results);
        }
        expect(counts).to.deep.equal([2, 1, 0]);
      });
      it('Treats a negative max wait as no limit', async function () {
        const queueCounts = [1, 1, 1, 1, 1, 0];
        mockOrg.onQuery(/FROM ApexTestQueueItem/, () =>
          new Array<unknown>(queueCounts.shift()).fill({ ApexClassId: '01p000000000001' })
        );
        const counts: number[] = [];
        for await (const results of SfQuery.waitForApexTests(org, null, -1)) {
          counts.push(results);
        }
        expect(counts).to.deep.equal([1, 1, 1, 1, 1, 0]);
      });
      it('Stops (without throwing) when the max wait is exceeded', async function () {
        mockOrg.onQuery(/FROM ApexTestQueueItem/, [{ ApexClassId: '01p000000000001' }]);
        const counts: number[] = [];
        // 60s max at a 30s interval = 2 polls
        for await (const results of SfQuery.waitForApexTests(org, null, 60)) {
          counts.push(results);
        }
        expect(counts).to.deep.equal([1, 1]);
        expect(mockOrg.soql.length).to.equal(2);
      });
      it('Stops waiting for a parent job that never starts', async function () {
        mockOrg.onQuery(/FROM AsyncApexJob/, [{ Id: '707000000000001' }]);
        mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
        const counts: number[] = [];
        for await (const results of SfQuery.waitForApexTests(org, '707000000000001', 60)) {
          counts.push(results);
        }
        // never reached the queue query
        expect(counts).to.deep.equal([]);
        expect(mockOrg.soql.length).to.equal(2);
        expect(mockOrg.soql.every((q) => q.includes('FROM AsyncApexJob'))).to.be.true;
      });
    });
    describe('waitForRecordCount bounds', () => {
      it('Polls at most maxWaitSeconds / sleep times', async function () {
        mockOrg.onQuery(/FROM Account/, [{ Id: '1' }]);
        const counts: number[] = [];
        // 2 seconds at 500ms = 4 polls (not 5)
        for await (const count of SfQuery.waitForRecordCount(org, 'SELECT Id FROM Account', 0, 2, 500)) {
          counts.push(count);
        }
        expect(counts).to.have.length(4);
      });
      it('Has no limit when maxWaitSeconds is 0', async function () {
        const recs = [[{ Id: '1' }], [{ Id: '1' }], [{ Id: '1' }], []];
        mockOrg.onQuery(/FROM Account/, () => recs.shift()!);
        const counts: number[] = [];
        for await (const count of SfQuery.waitForRecordCount(org, 'SELECT Id FROM Account', 0, 0, 500)) {
          counts.push(count);
        }
        expect(counts).to.deep.equal([1, 1, 1, 0]);
      });
    });
    testName = 'getInClause';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(SfQuery.getInClause(null as unknown as string[] | undefined, false)).to.be.null;
      });
      it('Can ' + testName, async function () {
        expect(SfQuery.getInClause(['one', 'two', 'three'], false)).to.equal("IN ('one','two','three')");
      });
      it('Can ' + testName + ' with numbers', async function () {
        expect(SfQuery.getInClause(['1', '2', '3'], true)).to.equal('IN (1,2,3)');
      });
      it('Can ' + testName + ' with defaults', async function () {
        expect(SfQuery.getInClause()).to.equal("IN ('')");
      });
    });
    testName = 'getValidationRules';
    describe(testName + ' Tests', () => {
      const rules = [
        {
          Id: '03d000000000001',
          Active: true,
          Description: 'Needs a name',
          EntityDefinition: { DeveloperName: 'Account' },
          ErrorDisplayField: 'Name',
          ErrorMessage: 'Name required',
        },
        {
          Id: '03d000000000002',
          Active: false,
          Description: null,
          EntityDefinition: { DeveloperName: 'Lead' },
          ErrorDisplayField: null,
          ErrorMessage: 'Bad lead',
        },
      ];
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getValidationRules(null as unknown as Org)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM ValidationRule/, rules, { tooling: true });
        const results = await SfQuery.getValidationRules(org);
        expect(results).to.be.instanceOf(Array<SfValidationRule>);
        expect(results!.length).to.equal(2);
        expect(results![0].name).to.equal('Account');
        expect(results![0].active).to.be.true;
        expect(results![1].active).to.be.false;
        expect(results![0].errorMessage).to.equal('Name required');
        expect(results![0].errorDisplayField).to.equal('Name');
        expect(results![0].errorConditionFormula).to.be.undefined;
        expect(mockOrg.soql).to.deep.equal([
          'SELECT Id,Active,Description,EntityDefinition.DeveloperName,ErrorDisplayField,ErrorMessage FROM ValidationRule',
        ]);
      });
      it('Can ' + testName + ' with a missing Metadata record or EntityDefinition', async function () {
        mockOrg.onQuery(/SELECT Id, Metadata FROM ValidationRule/, [], { tooling: true });
        mockOrg.onQuery(/FROM ValidationRule/, [{ ...rules[0], EntityDefinition: null }, rules[1]], { tooling: true });
        const results = await SfQuery.getValidationRules(org, true);
        expect(results!.length).to.equal(2);
        expect(results![0].name).to.be.undefined;
        expect(results![0].errorConditionFormula).to.be.undefined;
        expect(results![1].name).to.equal('Lead');
      });
      it('Can ' + testName + ' and logic', async function () {
        // Routes are matched in order, so the specific Metadata query goes first
        mockOrg.onQuery(
          /SELECT Id, Metadata FROM ValidationRule/,
          (soql) => {
            const id = soql.match(/Id='(\w+)'/)![1];
            return [{ Id: id, Metadata: { errorConditionFormula: `ISBLANK(Name) /* ${id} */` } }];
          },
          { tooling: true }
        );
        mockOrg.onQuery(/FROM ValidationRule/, rules, { tooling: true });
        const results = await SfQuery.getValidationRules(org, true);
        expect(results!.length).to.equal(2);
        expect(results![0].errorConditionFormula).to.equal('ISBLANK(Name) /* 03d000000000001 */');
        expect(results![1].errorConditionFormula).to.equal('ISBLANK(Name) /* 03d000000000002 */');
        expect(mockOrg.soql.length).to.equal(3);
        expect(mockOrg.soql[1]).to.equal("SELECT Id, Metadata FROM ValidationRule WHERE Id='03d000000000001'");
        expect(mockOrg.soql[2]).to.equal("SELECT Id, Metadata FROM ValidationRule WHERE Id='03d000000000002'");
      });
    });
  });
});
