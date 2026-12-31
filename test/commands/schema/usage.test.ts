import path from 'node:path';
import { expect } from 'chai';
import { readFile, utils } from 'xlsx';
import Usage from '../../../src/commands/schema/usage.js';
import Utils from '../../../src/helpers/utils.js';
import '../../../src/helpers/office.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';
import Setup from '../../helpers/setup.js';

describe('schema usage command Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('schema-usage');
  });

  const $$ = new MockTestContext();
  const reportPath = Setup.suiteTmp('schema-usage', 'report.xlsx');
  let mockOrg: MockOrg;

  const readSheets = (): Record<string, string[][]> => {
    const workbook = readFile(reportPath);
    const sheets: Record<string, string[][]> = {};
    for (const name of workbook.SheetNames) {
      sheets[name] = utils.sheet_to_json<string[]>(workbook.Sheets[name], { header: 1 });
    }
    return sheets;
  };

  beforeEach(async () => {
    await Utils.mkDirPath(Setup.suiteTmp('schema-usage'));
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  afterEach(async () => {
    await Utils.deleteFile(reportPath);
  });

  it('queries standard objects by name and custom objects by id and writes a sheet for each', async () => {
    mockOrg
      .onQuery(/FROM CustomObject/, [{ Id: '01I000000000001', DeveloperName: 'Widget' }], { tooling: true })
      .onQuery(
        /FROM CustomField WHERE TableEnumOrId = 'Account'/,
        [
          { Id: 'f1', DeveloperName: 'Region' },
          { Id: 'f2', DeveloperName: 'Tier' },
        ],
        { tooling: true }
      )
      .onQuery(/FROM CustomField WHERE TableEnumOrId = '01I000000000001'/, [{ Id: 'f3', DeveloperName: 'Size' }], {
        tooling: true,
      })
      .onQuery(
        /FROM MetadataComponentDependency/,
        (soql) =>
          soql.includes("'f3'")
            ? []
            : [
                {
                  RefMetadataComponentName: 'Account.Region__c',
                  MetadataComponentType: 'ApexClass',
                  MetadataComponentName: 'AccountService',
                },
                {
                  RefMetadataComponentName: 'Account.Tier__c',
                  MetadataComponentType: 'Flow',
                  MetadataComponentName: 'Tier_Flow',
                },
              ],
        { tooling: true }
      );

    const { logs, warnings, exitCode } = await runCommand(
      Usage,
      ['-m', 'Account, Widget__c', '-r', reportPath],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs.some((l) => l.startsWith('Writing CustomField usage report: ') && l.endsWith(path.resolve(reportPath)))).to
      .be.true;
    expect(mockOrg.soql[0]).to.equal("SELECT Id, DeveloperName FROM CustomObject WHERE DeveloperName IN ('Widget')");
    const dependencyQueries = mockOrg.soql.filter((q) => q.includes('MetadataComponentDependency'));
    expect(dependencyQueries).to.have.length(2);
    expect(dependencyQueries[0]).to.include("RefMetadataComponentId IN ('f1','f2')");
    expect(dependencyQueries[1]).to.include("RefMetadataComponentId IN ('f3')");

    const sheets = readSheets();
    expect(Object.keys(sheets)).to.have.members(['Account', 'Widget__c']);
    expect(sheets.Account).to.deep.equal([
      ['Field Name', 'Reference Type', 'Reference Name'],
      ['Account.Region__c', 'ApexClass', 'AccountService'],
      ['Account.Tier__c', 'Flow', 'Tier_Flow'],
    ]);
    expect(sheets.Widget__c).to.deep.equal([['Field Name', 'Reference Type', 'Reference Name']]);
  });

  it('returns the report path and sheet names as the result', async () => {
    mockOrg
      .onQuery(/FROM CustomField WHERE TableEnumOrId = 'Account'/, [{ Id: 'f1', DeveloperName: 'Region' }], {
        tooling: true,
      })
      .onQuery(/FROM MetadataComponentDependency/, [], { tooling: true });

    const { result, exitCode } = await runCommand(Usage, ['-m', 'Account', '-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(result).to.deep.equal({ reportPath: path.resolve(reportPath), sheets: ['Account'] });
  });

  it('does not query CustomObject when only standard objects are given', async () => {
    mockOrg
      .onQuery(/FROM CustomField/, [], { tooling: true })
      .onQuery(/FROM MetadataComponentDependency/, [], { tooling: true });

    const { exitCode } = await runCommand(Usage, ['-m', 'Lead', '-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(mockOrg.soql.some((q) => q.includes('FROM CustomObject'))).to.be.false;
    expect(Object.keys(readSheets())).to.deep.equal(['Lead']);
  });

  it('errors when a custom object cannot be found', async () => {
    mockOrg.onQuery(/FROM CustomObject/, [], { tooling: true });

    const { warnings, exitCode } = await runCommand(Usage, ['-m', 'Missing__c', '-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Custom object(s) not found: Missing__c']);
    expect(await Utils.pathExists(reportPath)).to.be.false;
  });

  it('requires the -m flag', async () => {
    const { warnings, exitCode } = await runCommand(Usage, [], $$, mockOrg);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include('Missing required flag');
    expect(exitCode).to.equal(1);
  });

  it('logs and rethrows when the report cannot be written', async () => {
    mockOrg
      .onQuery(/FROM CustomField/, [], { tooling: true })
      .onQuery(/FROM MetadataComponentDependency/, [], { tooling: true });

    const { logs, warnings, exitCode } = await runCommand(
      Usage,
      ['-m', 'Lead', '-r', Setup.suiteTmp('schema-usage', 'no-such-dir', 'sub', 'report.xlsx')],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(logs.some((l) => l.startsWith('Error writing usage report: '))).to.be.true;
  });
});
