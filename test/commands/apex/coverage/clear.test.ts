import { expect } from 'chai';
import { Org } from '@salesforce/core';
import Clear from '../../../../src/commands/apex/coverage/clear.js';
import SfConnection from '../../../../src/helpers/sf-connection.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';

describe('apex coverage clear Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let org: Org;

  const deletes = () => mockOrg.connectionRequests.filter((c) => c.method === 'DELETE');

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    org = await mockOrg.init();
  });

  const noPendingTests = () => mockOrg.onQuery(/FROM ApexTestQueueItem/, []);
  const deleteOk = () => mockOrg.onRequest('DELETE', /\/tooling\/sobjects\//, () => undefined);

  it('deletes each ApexCodeCoverageAggregate record through the tooling API', async () => {
    noPendingTests();
    deleteOk();
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [{ Id: '715000000000001' }, { Id: '715000000000002' }], {
      tooling: true,
    });

    const { logs, warnings, exitCode } = await runCommand(Clear, [], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal([
      'Checking for pending tests...',
      'Clearing Code Coverage Data.',
      'Clearing 2 ApexCodeCoverageAggregate records...',
      '(1/2) Deleted id: 715000000000001',
      '(2/2) Deleted id: 715000000000002',
      'Cleared.',
      'Done.',
    ]);
    expect(deletes().map((c) => c.url)).to.deep.equal([
      `${SfConnection.baseUrl(org.getConnection())}/tooling/sobjects/ApexCodeCoverageAggregate/715000000000001`,
      `${SfConnection.baseUrl(org.getConnection())}/tooling/sobjects/ApexCodeCoverageAggregate/715000000000002`,
    ]);
    expect(mockOrg.soql).to.include('SELECT Id FROM ApexCodeCoverageAggregate ');
  });

  it('returns the deleted record ids as the result', async () => {
    noPendingTests();
    deleteOk();
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [{ Id: '715000000000001' }, { Id: '715000000000002' }], {
      tooling: true,
    });

    const { result } = await runCommand(Clear, [], $$, mockOrg);

    expect(result).to.deep.equal({
      deleted: [
        { type: 'ApexCodeCoverageAggregate', id: '715000000000001' },
        { type: 'ApexCodeCoverageAggregate', id: '715000000000002' },
      ],
    });
  });

  it('does nothing when there is no coverage data', async () => {
    noPendingTests();
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });

    const { logs, exitCode } = await runCommand(Clear, [], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal(['Checking for pending tests...', 'Clearing Code Coverage Data.', 'Done.']);
    expect(deletes()).to.have.length(0);
  });

  it('limits the query to the named classes and triggers', async () => {
    noPendingTests();
    deleteOk();
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [{ Id: '715000000000009' }], { tooling: true });

    const { logs, exitCode } = await runCommand(Clear, ['-n', 'MyClass,MyTrigger'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(mockOrg.soql).to.include(
      "SELECT Id FROM ApexCodeCoverageAggregate  WHERE ApexClassorTrigger.Name in ('MyClass','MyTrigger')"
    );
    expect(logs).to.include('(1/1) Deleted id: 715000000000009');
  });

  it('clears every metadata type given with -m', async () => {
    noPendingTests();
    deleteOk();
    mockOrg.onQuery(/FROM ApexCodeCoverage /, [{ Id: '714000000000001' }], { tooling: true });
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [], { tooling: true });

    const { logs, exitCode } = await runCommand(
      Clear,
      ['-m', 'ApexCodeCoverage,ApexCodeCoverageAggregate'],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(0);
    expect(logs).to.include('Clearing 1 ApexCodeCoverage records...');
    expect(deletes()).to.have.length(1);
    expect(deletes()[0].url).to.match(/\/tooling\/sobjects\/ApexCodeCoverage\/714000000000001$/);
    expect(mockOrg.soql.filter((q) => q.includes('FROM ApexCodeCoverage'))).to.have.length(2);
  });

  it('waits without a limit for running tests to finish before clearing', async () => {
    // 20 polls still executing (past any bounded wait), then drained
    const counts = [...new Array<number>(20).fill(2), 0];
    mockOrg.onQuery(/FROM ApexTestQueueItem/, () => new Array<unknown>(counts.shift() ?? 0).fill({ ApexClassId: 'x' }));
    deleteOk();
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [{ Id: '715000000000001' }], { tooling: true });

    const { logs, warnings, exitCode } = await runCommand(Clear, [], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(mockOrg.soql.filter((q) => q.includes('ApexTestQueueItem'))).to.have.length(21);
    expect(logs).to.include('Clearing Code Coverage Data.');
    expect(deletes()).to.have.length(1);
  });

  it('reports an error when a delete fails', async () => {
    noPendingTests();
    mockOrg.onQuery(/FROM ApexCodeCoverageAggregate/, [{ Id: '715000000000001' }], { tooling: true });
    mockOrg.onRequest('DELETE', /\/tooling\/sobjects\//, () => {
      throw Object.assign(new Error('entity is deleted'), { errorCode: 'ENTITY_IS_DELETED', name: 'ENTITY_IS_DELETED' });
    });

    const { logs, warnings, exitCode } = await runCommand(Clear, [], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include('entity is deleted');
    expect(logs).to.include('Clearing Code Coverage Data.');
    expect(logs.some((l) => /^Clearing 1 \w+ records\.\.\.$/.test(l))).to.be.true;
    expect(logs).to.not.include('Cleared.');
  });
});
