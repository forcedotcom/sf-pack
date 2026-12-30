import { promises as fs } from 'node:fs';
import path from 'node:path';
import { expect } from 'chai';
import Profile from '../../../src/commands/source/profile.js';
import { SfPermission } from '../../../src/helpers/sf-permission.js';
import Utils from '../../../src/helpers/utils.js';
import Setup from '../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

describe('source profile Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('source-profile');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let dir: string;
  let profilesDir: string;
  let listCalls: string[];

  const fields = (...names: string[]) => ({ fields: names.map((name) => ({ name })) });
  const members = (...names: string[]) => names.map((fullName) => ({ fullName }));

  // What exists in the "org" for each metadata type the profile references
  const buildOrgMetadata = (): Record<string, any[]> => ({
    ApexClass: members('SOSDataMapper'),
    [SfPermission.apexPage]: members('AnswersHome'),
    CustomApplication: members('SOS'),
    CustomTab: members('Target_Document__c'),
    RecordType: members('SOS_Data_Codes__c.Accession_Program_Source_Code'),
    Layout: [],
  });
  let orgMetadata: Record<string, any[]>;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
    listCalls = [];
    orgMetadata = buildOrgMetadata();
    dir = path.resolve(Setup.suiteTmp('source-profile'));
    profilesDir = path.join(dir, 'profiles');
    await Utils.mkDirPath(profilesDir);
    await Utils.copyFile(
      path.join(Setup.sourceForceAppRoot, 'main', 'default', 'profiles', 'sample.profile-meta.xml'),
      path.join(profilesDir, 'sample.profile-meta.xml')
    );
    mockOrg.stubMetadata('list', (query: { type: string }) => {
      listCalls.push(query.type);
      return orgMetadata[query.type] ?? [];
    });
  });

  afterEach(async () => {
    await Utils.deleteDirectory(dir);
  });

  it('reports permissions that are missing in the org and standard tabs', async () => {
    mockOrg.onDescribe('Account', fields('Id', 'Name'));
    mockOrg.onDescribe('Contact', fields('Id', 'LastName'));

    const { logs, warnings, exitCode } = await runCommand(Profile, ['-p', profilesDir], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include(`Reading metadata in: ${profilesDir}`);
    const profilePath = logs.find((l) => l.startsWith('\tProcessing:'))?.slice('\tProcessing: '.length);
    expect(path.basename(profilePath!)).to.equal('sample.profile-meta.xml');
    expect(logs).to.include('CustomObjects: Account,Contact');
    expect(logs).to.include('Gathering (1/2) Account schema...');
    expect(logs).to.include('Gathering (2/2) Contact schema...');
    expect(logs).to.include('CustomFields: Account.Id,Account.Name,Contact.Id,Contact.LastName');
    expect(mockOrg.describeCalls).to.deep.equal(['Account', 'Contact']);
    // CustomObject / CustomField are not listed from the org, everything else is
    expect(listCalls).to.not.include('CustomObject');
    expect(listCalls).to.not.include('CustomField');
    expect(listCalls).to.include.members([
      'ApexClass',
      SfPermission.apexPage,
      'CustomApplication',
      'CustomTab',
      'RecordType',
    ]);

    expect(logs.some((l) => l.startsWith('Verifying (1/1)') && l.includes('sample.profile-meta.xml'))).to.be.true;
    expect(logs).to.include('Warnings & Errors:');
    // the profile's field is not part of the described objects
    expect(logs).to.include('\t\tSOS_Data_Codes__c.DoDM_1336_05_Required_Data_Code__c NOT visible/found in Org.');
    expect(logs).to.include('		Hidden_Document__c NOT visible/found in Org.');
    expect(logs).to.include('		Account-Account Layout NOT visible/found in Org.');
    // permissions that do exist in the org are not reported
    expect(logs.some((l) => l.includes('SOSDataMapper') && l.includes('NOT visible'))).to.be.false;
    expect(logs.some((l) => l.includes('Target_Document__c') && l.includes('NOT visible'))).to.be.false;
    // standard tabs cannot be deployed
    expect(logs).to.include(`\t\t\tSource_Document__c (*)`);
    expect(logs).to.include('(*) WARNING: Standard Tab permissions detected.');
    expect(logs).to.include('Salesforce does not expose Standard Tabs via the Metadata API.');
    expect(logs).to.include(
      `Compatibility with '${mockOrg.testData.username}' can only be ensured if these permissions are removed.`
    );
    // modifying is not requested: file untouched
    expect((await fs.readFile(profilePath!, 'utf8')).includes('standard-Source_Document__c')).to.be.true;
  });

  it('returns the verification summary as the command result', async () => {
    mockOrg.onDescribe('Account', fields('Id'));
    mockOrg.onDescribe('Contact', new Error('NOT_FOUND: The requested resource does not exist'));

    const { result } = await runCommand(Profile, ['-p', profilesDir], $$, mockOrg);

    expect(result).to.deep.equal({
      filesVerified: 1,
      customObjects: 2,
      objectsNotFoundInOrg: ['Contact'],
      hasStandardTabs: true,
    });
  });

  it('lists objects that cannot be described in the org', async () => {
    mockOrg.onDescribe('Account', fields('Id'));
    mockOrg.onDescribe('Contact', new Error('NOT_FOUND: The requested resource does not exist'));

    const { logs, exitCode } = await runCommand(Profile, ['-p', profilesDir], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs.some((l) => l.startsWith('Error Gathering Contact schema:'))).to.be.true;
    expect(logs).to.include('Objects Not Visible/Found:');
    expect(logs).to.include('\t\tContact');
    expect(logs).to.include('CustomFields: Account.Id');
    // permissions of the missing object are not reported as missing fields
    expect(logs.some((l) => l.includes('Contact') && l.includes('NOT visible/found in Org.'))).to.be.false;
  });

  it('logs metadata without a fullName and files that are not profiles', async () => {
    mockOrg.onDescribe('Account', fields('Id'));
    mockOrg.onDescribe('Contact', fields('Id'));
    orgMetadata[SfPermission.apexPage] = [{ id: 'x' }, ...members('AnswersHome')];
    await fs.writeFile(path.join(profilesDir, 'junk.profile-meta.xml'), '<Other><a>1</a></Other>');
    const { logs, exitCode } = await runCommand(Profile, ['-p', profilesDir], $$, mockOrg);
    expect(exitCode).to.equal(0);
    expect(logs).to.include(`Error No fullName field on type ${SfPermission.apexPage}`);
    expect(logs.some((l) => l.startsWith('	Unable to process file:') && l.includes('junk.profile-meta.xml'))).to.be.true;
    expect(logs.some((l) => l.startsWith('Verifying (1/1)'))).to.be.true;
  });
});
