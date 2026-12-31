import { expect } from 'chai';
import Execute from '../../../../src/commands/apex/coverage/execute.js';
import { SfQuery } from '../../../../src/helpers/sf-query.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';

const queueItem = { ApexClassId: '01p000000000001' };
const JOB_ID = '707000000000001';

// Shaped like the error jsforce rejects with
const httpError = (message: string, errorCode: string): Error =>
  Object.assign(new Error(message), { errorCode, name: errorCode });

describe('apex coverage execute Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;

  const queueRows = (counts: number[]) => () => new Array<unknown>(counts.shift() ?? 0).fill(queueItem);
  const queueCalls = () => mockOrg.connectionRequests.filter((c) => c.method === 'POST');

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  it('waits for already running tests to finish, then queues and waits for completion', async () => {
    // pre-check sees 2 running then 0; after queueing the job is no longer Queued and the queue drains 1 -> 0
    mockOrg.onQuery(/FROM ApexTestQueueItem/, queueRows([2, 0, 1, 0]));
    mockOrg.onQuery(/FROM AsyncApexJob/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => JOB_ID);

    const { logs, warnings, exitCode } = await runCommand(Execute, ['-w', '5'], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal([
      'Checking for pending tests...',
      'Apex Tests Queued',
      '1 Apex Test(s) remaining.',
      'Apex Tests Completed',
      'Done.',
    ]);
    expect(queueCalls()).to.have.length(1);
    expect(queueCalls()[0].url).to.match(/\/tooling\/runTestsAsynchronous\/$/);
    expect(queueCalls()[0].headers).to.deep.equal({ 'content-type': 'application/json' });
    expect(JSON.parse(queueCalls()[0].body as string)).to.deep.equal({
      classids: null,
      maxFailedTests: -1,
      testLevel: 'RunLocalTests',
      skipCodeCoverage: false,
    });
    expect(mockOrg.soql).to.include(`SELECT Id FROM AsyncApexJob WHERE Id = '${JOB_ID}' AND Status IN ('Queued')`);
    expect(mockOrg.soql.some((q) => q.endsWith(`AND ParentJobId = '${JOB_ID}'`))).to.be.true;
    // the 2 pending-test polls happened before the tests were queued
    expect(mockOrg.soql.filter((q) => !q.includes('ParentJobId') && q.includes('ApexTestQueueItem'))).to.have.length(2);
  });

  it('returns the job id with no remaining tests once completed, or only the job id with -w 0', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onQuery(/FROM AsyncApexJob/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => JOB_ID);

    const waited = await runCommand(Execute, ['-w', '5'], $$, mockOrg);
    expect(waited.result).to.deep.equal({ jobId: JOB_ID, remaining: 0 });

    const noWait = await runCommand(Execute, ['-w', '0'], $$, mockOrg);
    expect(noWait.result).to.deep.equal({ jobId: JOB_ID });
  });

  it('reports a 500 when queueing as a DailyAsyncApexTests limit error', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => {
      throw httpError('limit reached', 'ERROR_HTTP_500');
    });

    const { logs, warnings, exitCode } = await runCommand(Execute, [], $$, mockOrg);

    expect(warnings).to.deep.equal(['Unable to queue Apex Test(s) - check DailyAsyncApexTests limit.']);
    expect(exitCode).to.equal(1);
    expect(logs).to.deep.equal(['Checking for pending tests...', 'Done.']);
    expect(queueCalls()).to.have.length(1);
  });

  it('reports other queueing errors as a warning', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => {
      throw httpError('bad request', 'ERROR_HTTP_400');
    });

    const { logs, warnings, exitCode } = await runCommand(Execute, [], $$, mockOrg);

    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include('bad request');
    expect(warnings[0]).to.not.include('DailyAsyncApexTests');
    expect(exitCode).to.equal(1);
    expect(logs).to.deep.equal(['Checking for pending tests...', 'Done.']);
  });

  it('returns right after queueing with -w 0', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => JOB_ID);

    const { logs, warnings, exitCode } = await runCommand(Execute, ['-w', '0'], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal(['Checking for pending tests...', 'Apex Tests Queued', 'Done.']);
    // only the pending check, no polling of the new job
    expect(mockOrg.soql).to.have.length(1);
    expect(mockOrg.soql[0]).to.not.include('ParentJobId');
  });

  for (const waitArgs of [[], ['-w', '-1']]) {
    it(`waits without a limit for running tests when -w is ${waitArgs.length ? '-1' : 'omitted'}`, async () => {
      // 40 polls still executing (well past any bounded limit), then drained; after queueing: nothing left
      const queueSpy = $$.SANDBOX.spy(SfQuery, 'waitForApexTests');
      mockOrg.onQuery(/FROM ApexTestQueueItem/, queueRows([...new Array<number>(40).fill(3), 0, 0]));
      mockOrg.onQuery(/FROM AsyncApexJob/, []);
      mockOrg.onRequest('POST', /runTestsAsynchronous/, () => JOB_ID);

      const { logs, warnings, exitCode } = await runCommand(Execute, waitArgs, $$, mockOrg);

      expect(warnings).to.deep.equal([]);
      expect(exitCode).to.equal(0);
      expect(logs).to.include('Apex Tests Queued');
      expect(logs).to.include('Apex Tests Completed');
      expect(queueCalls()).to.have.length(1);
      // both waits are unlimited
      expect(queueSpy.args.map((a) => a[2])).to.deep.equal([0, 0]);
    });
  }

  it('errors without queueing when tests are already running (-w 0: checks once)', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, [queueItem]);

    const { warnings, exitCode } = await runCommand(Execute, ['-w', '0'], $$, mockOrg);

    expect(warnings).to.deep.equal(['1 Apex Test(s) are still executing - please try again later.']);
    expect(exitCode).to.equal(1);
    expect(queueCalls()).to.have.length(0);
    expect(mockOrg.soql).to.have.length(1);
  });

  it('bounds the pre-check by the -w minutes', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, [queueItem]);

    const { warnings, exitCode } = await runCommand(Execute, ['-w', '1'], $$, mockOrg);

    // 60s at 30s intervals = 2 polls, then the error
    expect(mockOrg.soql).to.have.length(2);
    expect(warnings).to.deep.equal(['1 Apex Test(s) are still executing - please try again later.']);
    expect(exitCode).to.equal(1);
    expect(queueCalls()).to.have.length(0);
  });

  it('errors when tests are still executing after the wait expires', async () => {
    // pre-check is empty; afterwards 2 tests never finish within -w 1 (60s at 30s intervals = 2 polls)
    let preCheck = true;
    mockOrg.onQuery(/FROM ApexTestQueueItem/, () => {
      if (preCheck) {
        preCheck = false;
        return [];
      }
      return [queueItem, queueItem];
    });
    mockOrg.onQuery(/FROM AsyncApexJob/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => JOB_ID);

    const { logs, warnings, exitCode } = await runCommand(Execute, ['-w', '1'], $$, mockOrg);

    expect(warnings).to.deep.equal(['2 Apex Test(s) are still executing - please try again later.']);
    expect(exitCode).to.equal(1);
    expect(logs).to.include('Apex Tests Queued');
    expect(logs.filter((l) => l === '2 Apex Test(s) remaining.')).to.have.length(2);
    expect(logs).to.not.include('Apex Tests Completed');
  });

  it('shares the -w minutes between the pre-check and the wait for the new tests', async () => {
    let offsetMs = 0;
    const realNow = Date.now.bind(Date);
    $$.SANDBOX.stub(Date, 'now').callsFake(() => realNow() + offsetMs);
    const original = SfQuery.waitForApexTests.bind(SfQuery);
    const limits: number[] = [];
    $$.SANDBOX.stub(SfQuery, 'waitForApexTests').callsFake((org, jobId, seconds) => {
      limits.push(seconds!);
      if (!jobId) {
        // pretend the pre-check used 40 seconds
        offsetMs += 40_000;
      }
      return original(org, jobId, seconds);
    });
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onQuery(/FROM AsyncApexJob/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => JOB_ID);

    const { exitCode } = await runCommand(Execute, ['-w', '2'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(limits).to.have.length(2);
    expect(limits[0]).to.equal(120);
    // 120s total - ~40s used by the pre-check
    expect(limits[1]).to.be.within(79, 80);
  });

  it('restores process.exitCode after the run', async () => {
    mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
    mockOrg.onRequest('POST', /runTestsAsynchronous/, () => {
      throw httpError('limit', 'ERROR_HTTP_500');
    });
    const before = process.exitCode;
    const { exitCode } = await runCommand(Execute, ['-w', '0'], $$, mockOrg);
    expect(exitCode).to.equal(1);
    expect(process.exitCode).to.equal(before);
  });
});
