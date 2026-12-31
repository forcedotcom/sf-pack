import { expect } from 'chai';
import Build from '../../../src/commands/package/build.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

describe('package build Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  it('warns it is deprecated, logs its description and exits 0', async () => {
    const { logs, warnings, exitCode, error, cmdStubs } = await runCommand(Build, [], $$, mockOrg);
    expect(error).to.be.undefined;
    expect(warnings).to.deep.equal(['The "build" command has been deprecated.']);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Done.');
    expect(cmdStubs.info.args.map((a) => a[0] as string)).to.deep.equal([String(Build.description)]);
  });

  it('returns its description as the result', async () => {
    const { result } = await runCommand(Build, [], $$, mockOrg);
    expect(result).to.deep.equal({ message: String(Build.description) });
  });
});
