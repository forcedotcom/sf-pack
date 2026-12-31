import { promises as fs } from 'node:fs';
import path from 'node:path';
import { expect } from 'chai';
import { read, utils } from 'xlsx';
import Permissions from '../../../src/commands/source/permissions.js';
import { PermissionSet, MetaDataPermission } from '../../../src/helpers/sf-permission.js';
import SfProject from '../../../src/helpers/sf-project.js';
import Utils from '../../../src/helpers/utils.js';
import Setup from '../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

describe('source permissions Tests', () => {

  after(async () => {
    await Setup.removeSuiteTmp('source-permissions');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let dir: string;
  let srcDir: string;
  let reportPath: string;
  let originalCwd: string;

  const sheets = async (): Promise<Record<string, string[][]>> => {
    const wb = read(await fs.readFile(reportPath));
    const result: Record<string, string[][]> = {};
    for (const name of wb.SheetNames) {
      result[name] = utils.sheet_to_json<string[]>(wb.Sheets[name], { header: 1, defval: '' });
    }
    return result;
  };

  beforeEach(async () => {
    originalCwd = process.cwd();
    mockOrg = new MockOrg($$);
    await mockOrg.init();
    dir = path.resolve(Setup.suiteTmp('source-permissions'));
    srcDir = path.join(dir, 'force-app');
    reportPath = path.join(dir, 'report.xlsx');
    // copy the fixtures so nothing under test/files can be touched
    await fs.cp(path.join(Setup.sourceForceAppRoot, 'main'), path.join(srcDir, 'main'), { recursive: true });
    // a differently named permission set, plus a second profile with different access
    const permsets = path.join(srcDir, 'main', 'default', 'permissionsets');
    await fs.rename(
      path.join(permsets, 'sample.permissionset-meta.xml'),
      path.join(permsets, 'SetOne.permissionset-meta.xml')
    );
    const profiles = path.join(srcDir, 'main', 'default', 'profiles');
    const sample = await fs.readFile(path.join(profiles, 'sample.profile-meta.xml'), 'utf8');
    await fs.writeFile(
      path.join(profiles, 'Other.profile-meta.xml'),
      sample.replace('<modifyAllRecords>true</modifyAllRecords>', '<modifyAllRecords>false</modifyAllRecords>')
    );
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await Utils.deleteDirectory(dir);
  });

  it('returns the report path and sheet names as the command result', async () => {
    const { result } = await runCommand(Permissions, ['-p', srcDir, '-r', reportPath], $$, mockOrg);

    expect(result).to.deep.equal({
      reportPath,
      sheets: [
        'Objects',
        'Fields',
        'Users',
        'Apex Classes',
        'Apex Pages',
        'Applications',
        'Tabs',
        'Record Types',
      ],
    });
  });

  it('writes an xlsx report with a column per profile / permission set', async () => {
    const { logs, warnings, exitCode } = await runCommand(
      Permissions,
      ['-p', srcDir, '-r', reportPath],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(process.cwd()).to.equal(originalCwd);
    expect(logs).to.include('Scanning metadata in: **/objects/*/*.object-meta.xml');
    expect(logs).to.include('Scanning metadata in: **/profiles/*.profile-meta.xml');
    expect(logs).to.include('Building Permissions Report');
    expect(logs).to.include(`Writing Report: ${reportPath}`);

    const book = await sheets();
    expect(Object.keys(book)).to.deep.equal([
      'Objects',
      'Fields',
      'Users',
      'Apex Classes',
      'Apex Pages',
      'Applications',
      'Tabs',
      'Record Types',
    ]);

    // permission sets are scanned before profiles; files within a folder are sorted
    expect(book['Objects']).to.deep.equal([
      ['API Name', 'SetOne', 'Other', 'sample'],
      ['Type', 'Permission Set', 'Profile', 'Profile'],
      ['Contact', 'All', 'C R U D V', 'All'],
      ['Account', 'C R U D V', 'C R U D V', 'C R U D V'],
    ]);
    expect(book['Fields'][2]).to.deep.equal(['SOS_Data_Codes__c.DoDM_1336_05_Required_Data_Code__c', 'R U', 'R U', 'R U']);

    expect(book['Apex Classes'].map((r) => r[0])).to.include('SOSDataMapper');
    expect(book['Apex Pages'].map((r) => r[0])).to.include('AnswersHome');
    expect(book['Applications'].map((r) => r[0])).to.include('SOS');
    expect(book['Users'].map((r) => r[0])).to.include('ViewPlatformEvents');
    expect(book['Tabs'].map((r) => r[0])).to.include('Target_Document__c');
  });

  it('only scans the folders passed with --folders', async () => {
    const { logs, warnings, exitCode } = await runCommand(
      Permissions,
      ['-p', srcDir, '-r', reportPath, '-f', '**/profiles/*.profile-meta.xml'],
      $$,
      mockOrg
    );
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs.filter((l) => l.startsWith('Scanning metadata in:'))).to.deep.equal([
      'Scanning metadata in: **/profiles/*.profile-meta.xml',
    ]);
    const objects = (await sheets())['Objects'];
    // two profiles (Other, sample) and no permission sets
    expect(objects[0].slice(1)).to.deep.equal(['Other', 'sample']);
    expect(objects[1].slice(1)).to.deep.equal(['Profile', 'Profile']);
    expect(objects.find((r) => r[0] === 'Contact')).to.deep.equal(['Contact', 'C R U D V', 'All']);
  });

  it('uses the default project directory when --source is omitted', async () => {
    $$.SANDBOX.stub(SfProject, 'default').resolves({ getDefaultDirectory: () => srcDir } as unknown as SfProject);
    const { warnings, exitCode } = await runCommand(Permissions, ['-r', reportPath], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(process.cwd()).to.equal(originalCwd);
    const objects = (await sheets())['Objects'];
    expect(objects[0]).to.deep.equal(['API Name', 'SetOne', 'Other', 'sample']);
  });

  it('replaces {ORG} in the -r path with the org username', async () => {
    const { result, exitCode } = await runCommand(
      Permissions,
      ['-p', srcDir, '-r', path.join(dir, 'report-{ORG}.xlsx')],
      $$,
      mockOrg
    );
    const expected = path.join(dir, `report-${mockOrg.testData.username}.xlsx`);
    expect(exitCode).to.equal(0);
    expect((result as { reportPath: string }).reportPath).to.equal(expected);
    expect((await fs.stat(expected)).isFile()).to.be.true;
  });

  it('keeps a profile and a permission set with the same name in separate columns', async () => {
    const profiles = path.join(srcDir, 'main', 'default', 'profiles');
    await fs.copyFile(
      path.join(profiles, 'sample.profile-meta.xml'),
      path.join(profiles, 'SetOne.profile-meta.xml')
    );
    const { warnings, exitCode } = await runCommand(Permissions, ['-p', srcDir, '-r', reportPath], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    const objects = (await sheets())['Objects'];
    expect(objects[0]).to.deep.equal(['API Name', 'SetOne', 'Other', 'SetOne', 'sample']);
    expect(objects[1]).to.deep.equal(['Type', 'Permission Set', 'Profile', 'Profile', 'Profile']);
    // permission set value and profile value both present (Contact: set 'All', profiles 'C R U D V'/'All'/'All')
    expect(objects.find((r) => r[0] === 'Contact')).to.deep.equal(['Contact', 'All', 'C R U D V', 'All', 'All']);
  });

  describe('buildSheet errors', () => {
    class TestPermissions extends Permissions {
      public set(map: Map<string, PermissionSet>): void {
        this.permissions = map;
      }
      public build(name: string): string[][] {
        return this.buildSheet(name);
      }
    }
    const permSet = (name: string): PermissionSet => {
      const ps = new PermissionSet();
      ps.name = name;
      ps.classAccesses = new Map([['MyClass', { toString: () => 'x' } as unknown as MetaDataPermission]]);
      return ps;
    };

    it('raises an error when a permission set cannot be found in the header collection', () => {
      const cmd = new TestPermissions([], {} as never);
      // a map whose keys change between iterations simulates an inconsistent header collection
      let calls = 0;
      const flaky = new Map<string, PermissionSet>([['Profile:A', permSet('A')]]);
      flaky[Symbol.iterator] = function* () {
        calls++;
        yield [calls === 1 ? 'Profile:A' : 'Profile:B', permSet('A')] as [string, PermissionSet];
      } as never;
      cmd.set(flaky);
      expect(() => cmd.build('classAccesses')).to.throw(/Unable to find name:'Profile:A' in header collection/);
    });
  });
});
