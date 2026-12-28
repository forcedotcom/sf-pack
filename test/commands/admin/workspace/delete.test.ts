import { expect } from 'chai';
import Delete from '../../../../src/commands/admin/workspace/delete.js';
import { RestAction } from '../../../../src/helpers/utils.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';

describe('admin workspace delete command Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;

  const deleteCalls = () => mockOrg.restCalls.filter((c) => c.action === RestAction.DELETE);

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  it('deletes the workspaces of the target org user by default', async () => {
    mockOrg.onQuery(/FROM IDEWorkspace/, [{ Id: '1dm000000000001' }, { Id: '1dm000000000002' }], { tooling: true });
    mockOrg.onRest(RestAction.DELETE, /tooling\/sobjects\/IDEWorkspace\//, undefined);

    const { logs, warnings, exitCode } = await runCommand(Delete, [], $$, mockOrg);

    const username = mockOrg.testData.username;
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(mockOrg.soql).to.deep.equal([
      `SELECT Id FROM IDEWorkspace WHERE CreatedById IN (SELECT Id FROM User WHERE Username = '${username}')`,
    ]);
    expect(logs).to.include('Deleting Workspaces for users:');
    expect(logs).to.include(`\t${username}`);
    expect(deleteCalls().map((c) => c.url.split('/tooling/')[1])).to.deep.equal([
      'sobjects/IDEWorkspace/1dm000000000001/',
      'sobjects/IDEWorkspace/1dm000000000002/',
    ]);
    expect(logs.filter((l) => l.startsWith('Deleted Workspace('))).to.have.length(2);
    expect(logs.every((l) => !l.includes('Error'))).to.be.true;
  });

  it('queries each (trimmed) user in -l and skips users without workspaces', async () => {
    mockOrg.onQuery(
      /FROM IDEWorkspace/,
      (soql) => (soql.includes("'a@test.org'") ? [{ Id: '1dm000000000009' }] : []),
      { tooling: true }
    );
    mockOrg.onRest(RestAction.DELETE, /IDEWorkspace/, undefined);

    const { logs, exitCode } = await runCommand(Delete, ['-l', 'a@test.org, b@test.org'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.include('\ta@test.org,b@test.org');
    expect(mockOrg.soql).to.have.length(2);
    expect(mockOrg.soql[1]).to.include("Username = 'b@test.org'");
    expect(logs).to.include("No workspaces found for user: 'b@test.org'.");
    expect(deleteCalls()).to.have.length(1);
  });

  it('warns, continues, and exits 1 when a delete fails', async () => {
    mockOrg.onQuery(/FROM IDEWorkspace/, [{ Id: '1dm000000000001' }], { tooling: true });
    mockOrg.onRest(RestAction.DELETE, /IDEWorkspace/, 'nope', { code: 400 });

    const { logs, warnings, exitCode } = await runCommand(Delete, ['-l', 'a@test.org,b@test.org'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings.filter((l) => l.startsWith('Error Deleting Workspace(s) ('))).to.have.length(2);
    expect(warnings.some((l) => l.endsWith("for user: 'b@test.org'."))).to.be.true;
    expect(logs.every((l) => !l.startsWith('Error Deleting'))).to.be.true;
  });
});
