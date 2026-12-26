import { expect } from 'chai';
import Query from '../../../src/commands/api/query.js';
import { RestAction } from '../../../src/helpers/utils.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

describe('api query Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  const queryCalls = () => mockOrg.restCalls.filter((c) => c.url.includes('/query?q='));

  it('GETs the encoded SOQL and logs the response and its records', async () => {
    const records = [{ Id: '001000000000001', Name: 'Acme & Co' }];
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, { totalSize: 1, done: true, records });

    const { logs, warnings, exitCode } = await runCommand(
      Query,
      ['-q', 'SELECT Id, Name FROM Account WHERE Name = \'Acme & Co\''],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(queryCalls()).to.have.length(1);
    expect(queryCalls()[0].url).to.equal(
      `${mockOrg.baseUrl}/query?q=${encodeURIComponent("SELECT Id, Name FROM Account WHERE Name = 'Acme & Co'")}`
    );
    expect(logs).to.have.length(3);
    expect(JSON.parse(logs[0]).body).to.deep.equal({ totalSize: 1, done: true, records });
    expect(JSON.parse(logs[0]).code).to.equal(200);
    expect(logs[1]).to.equal(JSON.stringify(records));
    expect(logs[2]).to.equal('Done.');
  });

  it('reports the response as an error when the query fails', async () => {
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, 'INVALID_FIELD', { code: 400 });

    const { logs, warnings, exitCode } = await runCommand(Query, ['-q', 'SELECT Bogus FROM Account'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    const parsed = JSON.parse(warnings[0]);
    expect(parsed.code).to.equal(400);
    expect(parsed.isError).to.equal(true);
    expect(parsed.body).to.equal('INVALID_FIELD');
    expect(logs).to.deep.equal(['Done.']);
  });

  it('requires the query flag', async () => {
    const { warnings, exitCode } = await runCommand(Query, [], $$, mockOrg);
    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.match(/Missing required flag/);
    expect(mockOrg.restCalls).to.have.length(0);
  });
});
