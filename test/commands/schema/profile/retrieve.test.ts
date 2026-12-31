import path from 'node:path';
import { expect } from 'chai';
import ProfileRetrieve from '../../../../src/commands/schema/profile/retrieve.js';
import SfProject from '../../../../src/helpers/sf-project.js';
import Utils from '../../../../src/helpers/utils.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';
import Setup from '../../../helpers/setup.js';

const profileJson = (name: string): any => ({
  fullName: name,
  custom: false,
  userLicense: `License ${name}`,
  loginHours: [],
  objectPermissions: [
    {
      object: 'Account',
      allowRead: true,
      allowCreate: true,
      allowEdit: true,
      allowDelete: false,
      viewAllRecords: false,
      modifyAllRecords: false,
    },
  ],
  fieldPermissions: [{ field: 'Account.Rating', editable: true, readable: true }],
});

describe('schema profile retrieve command Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('profile-retrieve');
  });

  const $$ = new MockTestContext();
  // relative to process.cwd(): the command joins the package directory to cwd
  const packageDir = Setup.suiteTmp('profile-retrieve', 'pkg');
  const profileDir = path.join(process.cwd(), packageDir, 'main', 'default', 'profiles');
  let mockOrg: MockOrg;

  const stubPackageDir = (dir: string | null): void => {
    const project = new SfProject();
    project.packageDirectories = dir ? [{ path: dir, default: true }] : [];
    $$.SANDBOX.stub(SfProject, 'default').resolves(project);
  };

  beforeEach(async () => {
    await Utils.mkDirPath(packageDir);
    mockOrg = new MockOrg($$);
    await mockOrg.init();
    mockOrg.onQuery(/from Profile/i, [
      { Id: '00e1', Name: 'System Administrator' },
      { Id: '00e2', Name: 'Support' },
    ]);
  });

  afterEach(async () => {
    await Utils.deleteDirectory(path.join(process.cwd(), packageDir));
  });

  it('matches profiles by their API name (System Administrator is Admin)', async () => {
    stubPackageDir(packageDir);

    const { warnings, exitCode, logs } = await runCommand(ProfileRetrieve, ['-n', 'System Administrator'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Profiles not found in Org: System Administrator']);
    expect(logs).to.have.length.greaterThan(0);
    expect(logs).to.not.include('Retrieving Profiles...');
  });

  it('writes the XML for each requested profile', async () => {
    stubPackageDir(packageDir);
    mockOrg
      .onQuery(/FROM ObjectPermissions/, [])
      .stubMetadata('read', (type: string, name: string) => {
        expect(type).to.equal('Profile');
        return profileJson(name);
      });

    const { logs, warnings, exitCode } = await runCommand(ProfileRetrieve, ['-n', 'Admin,Support'], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Retrieving Profiles...');
    expect(logs).to.include('Writing "Admin" profile to folder...');
    expect(logs).to.include('Writing "Support" profile to folder...');
    expect(logs).to.include(`Done. Profiles stored in folder-> ${profileDir}`);
    expect(mockOrg.soql[0]).to.equal('Select Id, Name from Profile');
    expect(mockOrg.soql.filter((q) => q.includes("Parent.ProfileId='00e1'"))).to.have.length(1);
    expect(mockOrg.soql.filter((q) => q.includes("Parent.ProfileId='00e2'"))).to.have.length(1);

    for (const name of ['Admin', 'Support']) {
      const xml = await Utils.readFile(path.join(profileDir, `${name}.profile-meta.xml`));
      expect(xml).to.include('<Profile xmlns="http://soap.sforce.com/2006/04/metadata">');
      // each file holds the profile that was requested for it
      expect(xml).to.include(`<userLicense>License ${name}</userLicense>`);
      expect(xml).to.include('<object>Account</object>');
      expect(xml).to.include('<field>Account.Rating</field>');
      // empty arrays are removed
      expect(xml).to.not.include('loginHours');
    }
    // the temporary download folder is removed
    expect(await Utils.pathExists(path.join(process.cwd(), Utils.tempFilesPath))).to.be.false;
  });

  it('returns the profile folder and retrieved profile names as the result', async () => {
    stubPackageDir(packageDir);
    mockOrg
      .onQuery(/FROM ObjectPermissions/, [])
      .stubMetadata('read', (_type: string, name: string) => profileJson(name));

    const { result, exitCode } = await runCommand(ProfileRetrieve, ['-n', 'Admin,Support'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(result).to.deep.equal({ profileDirPath: profileDir, profiles: ['Admin', 'Support'] });
  });

  it('adds object permissions missing from the retrieved profile', async () => {
    stubPackageDir(packageDir);
    mockOrg
      .onQuery(/FROM ObjectPermissions/, [
        {
          SObjectType: 'Company__c',
          PermissionsRead: true,
          PermissionsCreate: false,
          PermissionsEdit: false,
          PermissionsDelete: false,
          PermissionsViewAllRecords: false,
          PermissionsModifyAllRecords: false,
        },
      ])
      .onQuery(/FROM FieldPermissions/, [{ Field: 'Company__c.Name__c', PermissionsEdit: true, PermissionsRead: true }])
      .stubMetadata('read', profileJson('Admin'));

    const { warnings, exitCode } = await runCommand(ProfileRetrieve, ['-n', 'Admin'], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    const xml = await Utils.readFile(path.join(profileDir, 'Admin.profile-meta.xml'));
    expect(xml).to.include('<object>Company__c</object>');
    expect(xml).to.include('<field>Company__c.Name__c</field>');
  });

  it('refuses more than 5 profiles', async () => {
    stubPackageDir(packageDir);

    const { warnings, exitCode } = await runCommand(ProfileRetrieve, ['-n', 'a,b,c,d,e,f'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Only 5 Profiles can be retrieved at once']);
    expect(mockOrg.soql).to.have.length(1);
  });

  it('lists the profiles that are not in the org', async () => {
    stubPackageDir(packageDir);

    const { warnings, exitCode } = await runCommand(ProfileRetrieve, ['-n', 'Support,Nope,Missing'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Profiles not found in Org: Nope,Missing']);
  });

  it('fails when the default package folder does not exist', async () => {
    stubPackageDir(Setup.suiteTmp('profile-retrieve', 'no-such-folder'));

    const { warnings, exitCode } = await runCommand(ProfileRetrieve, ['-n', 'Support'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['No default folder found in sf-project.json file']);
    expect(mockOrg.soql).to.have.length(0);
  });
});
