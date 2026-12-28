import path from 'node:path';
import { expect } from 'chai';
import { readFile, utils } from 'xlsx';
import Access from '../../../../src/commands/admin/user/access.js';
import Utils from '../../../../src/helpers/utils.js';
import '../../../../src/helpers/office.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';
import Setup from '../../../helpers/setup.js';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const getSetupEntityAccessCallBack = async (id: string, label: string): Promise<any> => {
  return Promise.resolve([
    {
      Id: '1',
      SetupEntityId: id,
      ParentId: 'PermissionSet1',
    },
    {
      Id: '2',
      SetupEntityId: id,
      ParentId: 'PermissionSet2',
    },
    {
      Id: '3',
      SetupEntityId: id,
      ParentId: 'PermissionSet3',
    },
  ]);
};

const getPermissionSetAssignmentCallback = async (id: string, label: string): Promise<any[]> => {
  return Promise.resolve([
    {
      Id: '1',
      PermissionSetId: id,
      PermissionSet: {
        Label: label,
        ProfileId: 'ProfileId1',
        Profile: {
          Name: 'Name1',
        },
      },
      AssigneeId: 'AssigneeId1',
      Assignee: {
        Username: 'Username1',
      },
      ExpirationDate: 'ExpirationDate1',
    },
    {
      Id: '2',
      PermissionSetId: id,
      PermissionSet: {
        Label: label,
        ProfileId: 'ProfileId2',
        Profile: {
          Name: 'Name2',
        },
      },
      AssigneeId: 'AssigneeId2',
      Assignee: {
        Username: 'Username2',
      },
      ExpirationDate: 'ExpirationDate2',
    },
    {
      Id: '3',
      PermissionSetId: id,
      PermissionSet: {
        Label: label,
        ProfileId: 'ProfileId3',
        Profile: {
          Name: 'Name3',
        },
      },
      AssigneeId: 'AssigneeId3',
      Assignee: {
        Username: 'Username3',
      },
      ExpirationDate: 'ExpirationDate3',
    },
  ]);
};

describe('App Access Tests', () => {
  it('Can Get Access', async () => {
    const appMenuItems = [
      {
        Id: 'AppId1',
        ApplicationId: 'ApplicationId1',
        Name: 'AppName1',
        Label: 'AppLabel1',
      },
      {
        Id: 'AppId2',
        ApplicationId: 'ApplicationId2',
        Name: 'AppName2',
        Label: 'AppLabel2',
      },
    ];
    const permissionSetMap = new Map<string, any>();
    permissionSetMap.set('PermissionSet1', {
      Id: 'PermissionSet1',
      Label: 'PermissionSetLabel1',
    });
    permissionSetMap.set('PermissionSet2', {
      Id: 'PermissionSet2',
      Label: 'PermissionSetLabel2',
    });

    const results = await Access.getAppAccess(
      appMenuItems,
      permissionSetMap,
      getSetupEntityAccessCallBack,
      getPermissionSetAssignmentCallback
    );
    expect(results).not.null;
    expect(results.size).to.not.equal(0);
    for (const appLabel of results.keys()) {
      const accesses = results.get(appLabel);
      for (const access of accesses!) {
        expect(access.PermissionSetId).to.be.oneOf(['PermissionSet1', 'PermissionSet2']);
      }
    }
  });
});

describe('admin user access command Tests', () => {
  const $$ = new MockTestContext();
  const reportPath = Setup.getTmpPath('user-access-report.xlsx');
  let mockOrg: MockOrg;

  const assignment = (permSetId: string, label: string, userId: string, username: string, profile?: string): any => ({
    Id: `a-${userId}`,
    PermissionSetId: permSetId,
    PermissionSet: { Label: label, ProfileId: profile ? 'pid' : null, Profile: profile ? { Name: profile } : null },
    AssigneeId: userId,
    Assignee: { Username: username },
    ExpirationDate: null,
  });

  const mockStandardOrg = (): void => {
    mockOrg
      .onQuery(/FROM PermissionSet$/, [
        { Id: 'ps1', Label: 'Sales PS' },
        { Id: 'ps2', Label: 'Service PS' },
      ])
      .onQuery(/FROM AppMenuItem/, [
        { Id: 'm1', ApplicationId: 'app1', Name: 'Sales', Label: 'Sales' },
        { Id: 'm2', ApplicationId: 'app2', Name: 'Service', Label: 'Service' },
      ])
      .onQuery(/FROM SetupEntityAccess/, (soql) =>
        soql.includes("'app1'")
          ? [{ Id: 's1', SetupEntityId: 'app1', ParentId: 'ps1' }]
          : [
              { Id: 's2', SetupEntityId: 'app2', ParentId: 'ps1' },
              { Id: 's3', SetupEntityId: 'app2', ParentId: 'ps2' },
              { Id: 's4', SetupEntityId: 'app2', ParentId: 'unknown-ps' },
            ]
      )
      .onQuery(/FROM PermissionSetAssignment/, (soql) =>
        soql.includes("'ps1'")
          ? [assignment('ps1', 'Sales PS', 'u1', 'alice@test.org', 'Sales Profile')]
          : [assignment('ps2', 'Service PS', 'u2', 'bob@test.org')]
      );
  };

  const readSheets = (): Record<string, string[][]> => {
    const workbook = readFile(reportPath);
    const sheets: Record<string, string[][]> = {};
    for (const name of workbook.SheetNames) {
      sheets[name] = utils.sheet_to_json<string[]>(workbook.Sheets[name], { header: 1 });
    }
    return sheets;
  };

  beforeEach(async () => {
    await Utils.mkDirPath(Setup.tmpPath);
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  afterEach(async () => {
    await Utils.deleteFile(reportPath);
  });

  it('writes a sheet per app listing assignees of the permission sets that grant access', async () => {
    mockStandardOrg();

    const { logs, warnings, exitCode } = await runCommand(Access, ['-r', reportPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Getting PermissionSets...');
    expect(logs).to.include('Getting All App Access');
    expect(logs).to.include('Getting permissions for App: Sales<app1>');
    expect(logs).to.include('Getting permissions for App: Service<app2>');
    expect(logs).to.include('Getting Users for PermissionSet: Sales PS<ps1>');
    expect(logs).to.include('Getting Users for PermissionSet: Service PS<ps2>');
    expect(logs.some((l) => l.startsWith('Writing Report: ') && l.endsWith('user-access-report.xlsx'))).to.be.true;
    expect(mockOrg.soql).to.include('SELECT Id, ApplicationId, Name, Label FROM AppMenuItem');
    // The assignments of a permission set are only retrieved once even if multiple apps use it
    expect(mockOrg.soql.filter((q) => q.includes("PermissionSetId = 'ps1'"))).to.have.length(1);

    const sheets = readSheets();
    expect(Object.keys(sheets)).to.deep.equal(['Sales', 'Service']);
    expect(sheets.Sales[0]).to.deep.equal([
      'Username',
      'User Id',
      'PermissionSet Label',
      'PermissionSet Id',
      'Profile Label',
      'Profile Id',
      'Expiration Date',
    ]);
    expect(sheets.Sales[1].slice(0, 6)).to.deep.equal([
      'alice@test.org',
      'u1',
      'Sales PS',
      'ps1',
      'Sales Profile',
      'pid',
    ]);
    expect(sheets.Service).to.have.length(3);
    expect(sheets.Service.slice(1).map((r) => r[0])).to.deep.equal(['alice@test.org', 'bob@test.org']);
  });

  it('filters the apps by label with -l', async () => {
    mockStandardOrg();

    const { logs, exitCode } = await runCommand(Access, ['-r', reportPath, '-l', 'Sales,Service'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.include("Getting Specific App Access: 'Sales','Service'");
    expect(logs).to.not.include('Getting All App Access');
    expect(mockOrg.soql).to.include(
      "SELECT Id, ApplicationId, Name, Label FROM AppMenuItem WHERE Label IN ('Sales','Service')"
    );
  });

  it('reports a warning and exit code 1 when a query fails', async () => {
    mockOrg.onQuery(/FROM PermissionSet$/, []);
    // AppMenuItem is not mocked => MockOrg rejects

    const { warnings, exitCode } = await runCommand(Access, ['-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include('unmocked SOQL');
    expect(await Utils.pathExists(reportPath)).to.be.false;
  });

  it('logs the report and fails when the workbook cannot be written', async () => {
    mockStandardOrg();
    const badPath = path.join(Setup.tmpPath, 'does-not-exist', 'sub', 'report.xlsx');

    const { logs, warnings, exitCode } = await runCommand(Access, ['-r', badPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(logs.some((l) => l.startsWith('Error Writing XLSX Report: '))).to.be.true;
    expect(logs.some((l) => l.startsWith('Report: ') && l.includes('Sales') && l.includes('Username'))).to.be.true;
  });
});
