import { expect } from 'chai';
import { Org } from '@salesforce/core';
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
      expect(await SfQuery.getApexTestClasses(null)).to.be.null;
      expect(await SfQuery.getApexTestClasses(null, null)).to.be.null;
      expect(await SfQuery.getApexTestClasses(null, [''])).to.be.null;
    });
    it('Can get Test Classes', async function () {
      mockOrg.onQuery(/FROM ApexClass/, apexClasses, { tooling: true });
      const testClasses = await SfQuery.getApexTestClasses(org);
      expect(testClasses).to.be.instanceOf(Array);
      expect(testClasses.map((c) => c.name)).to.deep.equal(['AccountTest', 'MixedTest']);
      expect(testClasses[0].id).to.equal('01p000000000001');
      expect(mockOrg.soql).to.deep.equal([
        "SELECT Id, Name, SymbolTable FROM ApexClass WHERE NamespacePrefix IN ('') ORDER BY Name ASC",
      ]);
    });
    it('Can get classes with no Tests By Namespace', async function () {
      mockOrg.onQuery(/FROM ApexClass/, [], { tooling: true });
      const testClasses = await SfQuery.getApexTestClasses(org, ['ltngsharing', 'SDOC']);
      expect(testClasses).to.be.instanceOf(Array);
      expect(testClasses.length).to.equal(0);
      expect(mockOrg.soql[0]).to.equal(
        "SELECT Id, Name, SymbolTable FROM ApexClass WHERE NamespacePrefix IN ('ltngsharing','SDOC') ORDER BY Name ASC"
      );
    });
  });

  describe('getCodeCoverage Tests', () => {
    it('Can Handle Null', async function () {
      expect(await SfQuery.getCodeCoverage(null)).to.be.null;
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
      codeCoverage.calculateCodeCoverage();

      expect(codeCoverage).to.be.instanceOf(SfCodeCoverage);
      expect(codeCoverage.codeCoverage.length).to.equal(3);
      expect(codeCoverage.codeCoverage[0].name).to.equal('AccountService');
      expect(codeCoverage.codeCoverage[2].name).to.be.undefined;
      expect(codeCoverage.codeCoverage[2].coveredLines).to.deep.equal([]);
      expect(codeCoverage.totalCoveredLines).to.equal(4);
      expect(codeCoverage.totalUncoveredLines).to.equal(4);
      expect(codeCoverage.codeCoveragePercent).to.equal(50);
      expect(mockOrg.soql[0]).to.equal(
        'SELECT ApexClassOrTrigger.Name,ApexClassOrTriggerId,NumLinesCovered,NumLinesUncovered,Coverage FROM ApexCodeCoverageAggregate ORDER BY ApexClassOrTrigger.Name ASC'
      );
    });
    it('Can get Code Coverage with no records', async function () {
      mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });
      const codeCoverage = await SfQuery.getCodeCoverage(org);
      codeCoverage.calculateCodeCoverage();
      expect(codeCoverage.codeCoverage.length).to.equal(0);
      expect(codeCoverage.totalCoveredLines).to.equal(0);
      expect(codeCoverage.codeCoveragePercent).to.equal(0);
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
        expect(await SfQuery.getCustomApplications(null)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM AppMenuItem/, [
          { Id: '0DS000000000001', ApplicationId: '06m000000000001', Label: 'Sales' },
          { Id: '0DS000000000002', ApplicationId: '06m000000000002', Label: 'Service' },
        ]);
        const results = await SfQuery.getCustomApplications(org);
        expect(results).to.be.instanceOf(Array<SfEntity>);
        expect(results.map((r) => [r.id, r.name])).to.deep.equal([
          ['0DS000000000001', 'Sales'],
          ['0DS000000000002', 'Service'],
        ]);
        expect(mockOrg.soql).to.deep.equal(["SELECT Id, ApplicationId, Label FROM AppMenuItem WHERE Type='TabSet'"]);
      });
    });
    testName = 'getSetupEntityTypes';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getSetupEntityTypes(null)).to.be.null;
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
        expect(await SfQuery.getFolders(null)).to.be.null;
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
        expect(results.length).to.equal(2);
        expect(results[0]).to.be.instanceOf(SfFolder);
        expect(results[1].parentId).to.equal('00l000000000001');
        expect(results[1].developerName).to.equal('Sub_Reports');
        expect(results[1].type).to.equal('Report');
        expect(results[1].name).to.equal('Sub Reports');
        expect(mockOrg.soql).to.deep.equal(['SELECT Id,ParentId,Name,DeveloperName,Type FROM Folder ORDER BY ParentId']);
      });
    });

    testName = 'getPermissions';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getPermissions(null)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM PermissionSet/, [
          { Id: '0PS000000000001', Name: 'X00e000000000001', Profile: { Name: 'Admin' }, IsOwnedByProfile: true },
          { Id: '0PS000000000002', Name: 'Sales_Access', Profile: null, IsOwnedByProfile: false },
        ]);
        const results = await SfQuery.getPermissions(org);
        expect(results).to.be.instanceOf(Map<string, SfPermissionSet>);
        expect(results.size).to.equal(2);
        expect(results.get('0PS000000000001').profileName).to.equal('Admin');
        expect(results.get('0PS000000000001').isOwnedByProfile).to.be.true;
        expect(results.get('0PS000000000002').profileName).to.be.undefined;
        expect(results.get('0PS000000000002').name).to.equal('Sales_Access');
        expect(mockOrg.soql).to.deep.equal([
          'SELECT Id,Name,Profile.Name,IsOwnedByProfile FROM PermissionSet ORDER BY Profile.Name, Name',
        ]);
      });
    });
    testName = 'getObjectPermissions';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getObjectPermissions(null, null)).to.be.null;
        expect(await SfQuery.getObjectPermissions(org, '')).to.be.null;
        expect(await SfQuery.getObjectPermissions(org, null)).to.be.null;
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
        expect(results.length).to.equal(1);
        const perm = results[0];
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
          "SELECT Id,ParentId,PermissionsCreate,PermissionsDelete,PermissionsEdit,PermissionsModifyAllRecords,PermissionsRead,PermissionsViewAllRecords,SObjectType FROM ObjectPermissions WHERE SObjectType='Account' ORDER BY SObjectType"
        );
      });
    });
    testName = 'getFieldPermissions';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getFieldPermissions(null, null)).to.be.null;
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
        expect(results.length).to.equal(2);
        expect(results[0]).to.be.instanceOf(SfFieldPermission);
        expect(results[0].permissionType).to.equal('Field');
        expect(results[1].name).to.equal('Account.Phone');
        expect(results[1].permissionsEdit).to.be.false;
        expect(results[1].permissionsRead).to.be.true;
        expect(results[1].parentId).to.equal('0PS000000000002');
        expect(mockOrg.soql).to.deep.equal([
          "SELECT Id,ParentId,PermissionsEdit,PermissionsRead,Field FROM FieldPermissions WHERE SobjectType = 'Account' ORDER BY Field",
        ]);
      });
    });
    testName = 'getSetupEntityAccessForTypes';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(await SfQuery.getSetupEntityAccessForTypes(null, [])).to.be.null;
        expect(await SfQuery.getSetupEntityAccessForTypes(org, [])).to.be.null;
        expect(await SfQuery.getSetupEntityAccessForTypes(org, null)).to.be.null;
        expect(mockOrg.soql.length).to.equal(0);
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM SetupEntityAccess/, [
          { SetupEntityId: '01p000000000001', SetupEntityType: 'ApexClass' },
          { SetupEntityId: '0DS000000000001', SetupEntityType: 'TabSet' },
        ]);
        const results = await SfQuery.getSetupEntityAccessForTypes(org, ['ApexClass', 'TabSet']);
        expect(results.length).to.equal(2);
        expect(results[0]).to.be.instanceOf(SfSetupEntityAccess);
        expect(results[0].setupEntityId).to.equal('01p000000000001');
        expect(results[1].setupEntityType).to.equal('TabSet');
        expect(mockOrg.soql).to.deep.equal([
          "SELECT SetupEntityId,SetupEntityType FROM SetupEntityAccess WHERE SetupEntityType IN ('ApexClass','TabSet') GROUP BY SetupEntityId,SetupEntityType ORDER BY SetupEntityType",
        ]);
      });
    });
    testName = 'waitForApexTests';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        for await (const results of SfQuery.waitForApexTests(null, null, null)) {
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
        for await (const results of SfQuery.waitForApexTests(org, '707000000000001', 60)) {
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
    testName = 'getInClause';
    describe(testName + ' Tests', () => {
      it('Can ' + testName + ' Handle Null', async function () {
        expect(SfQuery.getInClause(null, false)).to.be.null;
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
        expect(await SfQuery.getValidationRules(null)).to.be.null;
      });
      it('Can ' + testName, async function () {
        mockOrg.onQuery(/FROM ValidationRule/, rules, { tooling: true });
        const results = await SfQuery.getValidationRules(org);
        expect(results).to.be.instanceOf(Array<SfValidationRule>);
        expect(results.length).to.equal(2);
        expect(results[0].name).to.equal('Account');
        expect(results[0].active).to.be.true;
        expect(results[1].active).to.be.false;
        expect(results[0].errorMessage).to.equal('Name required');
        expect(results[0].errorDisplayField).to.equal('Name');
        expect(results[0].errorConditionFormula).to.be.undefined;
        expect(mockOrg.soql).to.deep.equal([
          'SELECT Id,Active,Description,EntityDefinition.DeveloperName,ErrorDisplayField,ErrorMessage FROM ValidationRule',
        ]);
      });
      it('Can ' + testName + ' and logic', async function () {
        // Routes are matched in order, so the specific Metadata query goes first
        mockOrg.onQuery(
          /SELECT Id, Metadata FROM ValidationRule/,
          (soql) => {
            const id = soql.match(/Id='(\w+)'/)[1];
            return [{ Id: id, Metadata: { errorConditionFormula: `ISBLANK(Name) /* ${id} */` } }];
          },
          { tooling: true }
        );
        mockOrg.onQuery(/FROM ValidationRule/, rules, { tooling: true });
        const results = await SfQuery.getValidationRules(org, true);
        expect(results.length).to.equal(2);
        expect(results[0].errorConditionFormula).to.equal('ISBLANK(Name) /* 03d000000000001 */');
        expect(results[1].errorConditionFormula).to.equal('ISBLANK(Name) /* 03d000000000002 */');
        expect(mockOrg.soql.length).to.equal(3);
        expect(mockOrg.soql[1]).to.equal("SELECT Id, Metadata FROM ValidationRule WHERE Id='03d000000000001'");
        expect(mockOrg.soql[2]).to.equal("SELECT Id, Metadata FROM ValidationRule WHERE Id='03d000000000002'");
      });
    });
  });
});
