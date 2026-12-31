import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { readFile, utils } from 'xlsx';
import Report from '../../../../src/commands/apex/coverage/report.js';
import Setup from '../../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';

const queueItem = { ApexClassId: '01p000000000001' };

const coverageRows = [
  {
    ApexClassOrTriggerId: '01p000000000001',
    ApexClassOrTrigger: { Name: 'AccountService' },
    Coverage: { coveredLines: [1, 2, 3], uncoveredLines: [4] },
  },
  {
    ApexClassOrTriggerId: '01p000000000002',
    ApexClassOrTrigger: { Name: 'ContactTrigger' },
    Coverage: { coveredLines: [1], uncoveredLines: [2, 3, 4] },
  },
  { ApexClassOrTriggerId: '01p000000000003', ApexClassOrTrigger: { Name: 'Empty' } },
];

const failureRow = {
  ApexClass: { Name: 'AccountServiceTest' },
  MethodName: 'testFails',
  Message: 'System.AssertException',
  StackTrace: 'Class.AccountServiceTest.testFails: line 9',
  AsyncApexJobId: '707000000000001',
  ApexTestRunResultId: '05m000000000001',
  TestTimestamp: '2026-01-01T00:00:00.000+0000',
};

describe('apex coverage report Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('apex-coverage-report');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  const reportPath = Setup.suiteTmp('apex-coverage-report', 'report.xlsx');

  const sheet = (name: string): string[][] => {
    const wb = readFile(reportPath);
    return utils.sheet_to_json<string[]>(wb.Sheets[name], { header: 1, raw: false });
  };

  beforeEach(async () => {
    await fs.mkdir(Setup.suiteTmp('apex-coverage-report'), { recursive: true });
    await fs.rm(reportPath, { force: true });
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  afterEach(async () => {
    await fs.rm(reportPath, { force: true });
  });

  it('returns the report path and the sheet names as the result', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, coverageRows, { tooling: true });
    mockOrg.onQuery(/FROM ApexTestResult/, [failureRow]);

    const { result } = await runCommand(Report, ['-r', reportPath], $$, mockOrg);

    expect(result).to.deep.equal({
      reportPath: path.resolve(reportPath),
      sheets: [`${mockOrg.testData.username} Code Coverage`.slice(0, 31), 'Code Coverage Details', 'Apex Test Failures'],
    });
  });

  it('writes coverage, details and failures sheets', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, coverageRows, { tooling: true });
    mockOrg.onQuery(/FROM ApexTestResult/, [failureRow]);

    const { logs, warnings, exitCode } = await runCommand(Report, ['-r', reportPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal([
      'Checking for pending tests...',
      'Getting Code Coverage Report Data.',
      `${path.resolve(reportPath)} written.`,
      'Done.',
    ]);

    const summaryName = `${mockOrg.testData.username} Code Coverage`.slice(0, 31);
    expect(readFile(reportPath).SheetNames).to.deep.equal([summaryName, 'Code Coverage Details', 'Apex Test Failures']);

    // 4 covered, 4 uncovered of 8 lines in 3 classes
    expect(sheet(summaryName)).to.deep.equal([
      ['Total Classes', 'Total Lines', 'Total Covered', 'Total Uncovered', 'Total % Covered'],
      ['3', '8', '4', '4', '50.000'],
    ]);
    expect(sheet('Code Coverage Details')).to.deep.equal([
      ['Class Name', 'Covered Lines', 'Uncovered Lines', '% Covered'],
      ['AccountService', '3', '1', '75.000'],
      ['ContactTrigger', '1', '3', '25.000'],
      ['Empty', '0', '0', '0.000'],
    ]);
    expect(sheet('Apex Test Failures')).to.deep.equal([
      [
        'Class Name',
        'Method Name',
        'Error Message',
        'Stack Trace',
        'AsyncApexJobId',
        'ApexTestRunResultId',
        'TestTimestamp',
      ],
      [
        'AccountServiceTest',
        'testFails',
        'System.AssertException',
        'Class.AccountServiceTest.testFails: line 9',
        '707000000000001',
        '05m000000000001',
        '2026-01-01T00:00:00.000+0000',
      ],
    ]);

    const failureQuery = mockOrg.soql.find((q) => q.includes('FROM ApexTestResult'));
    expect(failureQuery).to.include("Outcome='Fail'");
    expect(failureQuery).to.match(/SystemModstamp >= \d{4}-\d{2}-\d{2}T00:00:00\.000Z/);
  });

  it('writes a report with only headers when there is no data', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });
    mockOrg.onQuery(/FROM ApexTestResult/, []);

    const { exitCode } = await runCommand(Report, ['-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    const summaryName = `${mockOrg.testData.username} Code Coverage`.slice(0, 31);
    expect(sheet(summaryName)[1]).to.deep.equal(['0', '0', '0', '0', '0.000']);
    expect(sheet('Code Coverage Details')).to.have.length(1);
    expect(sheet('Apex Test Failures')).to.have.length(1);
  });

  it('replaces {ORG} in the -r path with the org alias', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });
    mockOrg.onQuery(/FROM ApexTestResult/, []);
    const orgReportPath = path.resolve(
      Setup.suiteTmp('apex-coverage-report', `report-${mockOrg.testData.username}.xlsx`)
    );
    await fs.rm(orgReportPath, { force: true });

    const { exitCode, logs } = await runCommand(
      Report,
      ['-r', Setup.suiteTmp('apex-coverage-report', 'report-{ORG}.xlsx')],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(0);
    expect(logs).to.include(`${orgReportPath} written.`);
    expect((await fs.stat(orgReportPath)).isFile()).to.be.true;
    await fs.rm(orgReportPath, { force: true });
  });

  it('waits for running tests and then reports', async () => {
    const counts = [2, 0];
    mockOrg.onQuery(/FROM ApexTestQueueItem/, () => new Array<unknown>(counts.shift() ?? 0).fill(queueItem));
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });
    mockOrg.onQuery(/FROM ApexTestResult/, []);

    const { exitCode, logs } = await runCommand(Report, ['-r', reportPath, '-w', '5'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(counts).to.deep.equal([]);
    expect(logs).to.include(`${path.resolve(reportPath)} written.`);
  });

  it('errors when tests are still running after the wait expires', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, [queueItem, queueItem, queueItem]);

    const { logs, warnings, exitCode } = await runCommand(Report, ['-r', reportPath, '-w', '1'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['3 Apex Test(s) are still executing - please try again later.']);
    expect(logs).to.include('Checking for pending tests...');
    expect(logs).to.not.include('Getting Code Coverage Report Data.');
    expect(await fs.stat(reportPath).catch(() => null)).to.equal(null);
  });

  it('fails at once with -w 0 when tests are running', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, [queueItem, queueItem]);

    const { warnings, exitCode } = await runCommand(Report, ['-r', reportPath, '-w', '0'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['2 Apex Test(s) are still executing - please try again later.']);
    // a single check, no polling
    expect(mockOrg.soql.filter((q) => q.includes('FROM ApexTestQueueItem'))).to.have.length(1);
    expect(await fs.stat(reportPath).catch(() => null)).to.equal(null);
  });

  it('reports without waiting with -w 0 when no tests are running', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });
    mockOrg.onQuery(/FROM ApexTestResult/, []);

    const { logs, exitCode } = await runCommand(Report, ['-r', reportPath, '-w', '0'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.include(`${path.resolve(reportPath)} written.`);
  });
});
