import { expect } from 'chai';
import Query from '../../../src/commands/api/query.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

describe('api query Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  it('GETs the encoded SOQL and logs the response and its records', async () => {
    const records = [{ Id: '001000000000001', Name: 'Acme & Co' }];
    mockOrg.onQuery(/FROM Account/, records);

    const { logs, warnings, exitCode } = await runCommand(
      Query,
      ['-q', 'SELECT Id, Name FROM Account WHERE Name = \'Acme & Co\''],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(mockOrg.soql).to.deep.equal(["SELECT Id, Name FROM Account WHERE Name = 'Acme & Co'"]);
    expect(logs).to.have.length(3);
    expect(JSON.parse(logs[0]).body).to.deep.equal({ done: true, totalSize: 1, records });
    expect(JSON.parse(logs[0]).code).to.equal(200);
    expect(logs[1]).to.equal(JSON.stringify(records));
    expect(logs[2]).to.equal('Done.');
  });

  it('reports the response as an error when the query fails', async () => {
    mockOrg.onQuery(/Bogus/, () => {
      throw Object.assign(new Error("No such column 'Bogus' on entity 'Account'"), { errorCode: 'INVALID_FIELD' });
    });

    const { logs, warnings, exitCode } = await runCommand(Query, ['-q', 'SELECT Bogus FROM Account'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include("No such column 'Bogus' on entity 'Account'");
    expect(logs).to.deep.equal(['Done.']);
  });

  it('requires the query flag', async () => {
    const { warnings, exitCode } = await runCommand(Query, [], $$, mockOrg);
    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.match(/Missing required flag/);
    expect(mockOrg.soql).to.have.length(0);
  });

  it('returns the response body as the command result', async () => {
    const records = [{ Id: '001000000000001', Name: 'Acme' }];
    mockOrg.onQuery(/FROM Account/, records);

    const { result, exitCode } = await runCommand(Query, ['-q', 'SELECT Id, Name FROM Account'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(result).to.deep.equal({ done: true, totalSize: 1, records });
  });
});
