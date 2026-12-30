import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { StateAggregator } from '@salesforce/core';
import Unmask from '../../../../src/commands/admin/user/unmask.js';
import Utils from '../../../../src/helpers/utils.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';
import Setup from '../../../helpers/setup.js';

describe('admin user unmask command Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('admin-user-unmask');
  });

  const $$ = new MockTestContext();
  const optionsFile = Setup.suiteTmp('admin-user-unmask', 'options.json');
  let mockOrg: MockOrg;

  const user = (id: string, username: string, email: string): any => ({ Id: id, Username: username, Email: email });
  const PATCH_URL = /composite\/sobjects$/;
  const patchCalls = () => mockOrg.connectionRequests.filter((c) => c.method === 'PATCH');
  const patchBodies = () => patchCalls().map((c) => JSON.parse(c.body as string));

  beforeEach(async () => {
    await Utils.mkDirPath(Setup.suiteTmp('admin-user-unmask'));
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  afterEach(async () => {
    await Utils.deleteFile(optionsFile);
  });

  it('removes .invalid from the emails of the users in -l and reports success and failures', async () => {
    mockOrg.onQuery(/FROM User/, [
      user('005A', 'a@test.org', 'a@example.com.invalid'),
      user('005B', 'b@test.org', 'b@example.com.invalid'),
      user('005C', 'c@test.org', 'c@example.com'),
    ]);
    mockOrg.onRequest('PATCH', PATCH_URL, () => [
      { id: '005A', success: true, errors: [] },
      { id: '005B', success: false, errors: [{ statusCode: 'INVALID_EMAIL_ADDRESS', message: 'bad email', fields: ['Email'] }] },
    ]);

    const { logs, warnings, exitCode } = await runCommand(
      Unmask,
      ['-l', 'a@test.org,b@test.org,c@test.org,missing@test.org'],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([
      'Users not found: missing@test.org',
      'Failed to unmask b@test.org: bad email',
    ]);
    expect(exitCode).to.equal(1);
    expect(mockOrg.soql).to.deep.equal([
      "SELECT Id, username, IsActive, Email FROM User WHERE Username IN ('a@test.org','b@test.org','c@test.org','missing@test.org')",
    ]);
    expect(logs).to.include('Unmasking users...');
    expect(logs).to.include('Retrieving Users...');
    expect(logs).to.include('User Query Results:');
    expect(logs).to.include.members(['Found:', 'NOT Found:', '\ta@test.org', '\tmissing@test.org']);
    expect(logs).to.include('Unmasking Users...');
    expect(logs).to.include('a@test.org a@example.com.invalid => a@example.com');
    expect(logs).to.include('b@test.org b@example.com.invalid');
    expect(logs).to.include('\t=> bad email');

    // only masked users are patched; unmasked c@ is left alone
    expect(patchCalls()).to.have.length(1);
    expect(patchBodies()[0]).to.deep.equal({
      allOrNone: false,
      records: [
        { id: '005A', attributes: { type: 'User' }, Email: 'a@example.com' },
        { id: '005B', attributes: { type: 'User' }, Email: 'b@example.com' },
      ],
    });
  });

  it('returns the unmasked, failed and not found users as the result', async () => {
    mockOrg.onQuery(/FROM User/, [
      user('005A', 'a@test.org', 'a@example.com.invalid'),
      user('005B', 'b@test.org', 'b@example.com.invalid'),
    ]);
    mockOrg.onRequest('PATCH', PATCH_URL, () => [
      { id: '005A', success: true, errors: [] },
      { id: '005B', success: false, errors: [{ statusCode: 'INVALID_EMAIL_ADDRESS', message: 'bad email', fields: ['Email'] }] },
    ]);

    const { result } = await runCommand(Unmask, ['-l', 'a@test.org,b@test.org,missing@test.org'], $$, mockOrg);

    expect(result).to.deep.equal({
      unmasked: ['a@test.org'],
      failed: [{ username: 'b@test.org', error: 'bad email' }],
      notFound: ['missing@test.org'],
    });
  });

  it('trims whitespace around the usernames in -l and ignores empty entries', async () => {
    mockOrg.onQuery(/FROM User/, [user('005A', 'a@test.org', 'a@example.com')]);

    const { exitCode, warnings } = await runCommand(Unmask, ['-l', 'a@test.org, b@test.org , ,'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Users not found: b@test.org']);
    expect(mockOrg.soql).to.deep.equal([
      "SELECT Id, username, IsActive, Email FROM User WHERE Username IN ('a@test.org','b@test.org')",
    ]);
  });

  it('does nothing when no found user is masked', async () => {
    mockOrg.onQuery(/FROM User/, [user('005C', 'c@test.org', 'c@example.com')]);

    const { logs, exitCode } = await runCommand(Unmask, ['-l', 'c@test.org'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.include('No Masked Users Found.');
    expect(logs).to.not.include('Unmasking Users...');
    expect(patchCalls()).to.have.length(0);
  });

  it('uses the usernames and userQuery of the --options file for the target org', async () => {
    const alias = mockOrg.testData.username;
    await fs.writeFile(
      optionsFile,
      JSON.stringify({
        userQuery: 'SELECT Id, Username, Email FROM User WHERE IsActive = true',
        sandboxes: [
          ['OTHER', ['other@test.org']],
          [alias.toUpperCase(), [' x@test.org ', 'y@test.org', '  ']],
        ],
      })
    );
    mockOrg.onQuery(/FROM User/, [user('005X', 'x@test.org', 'x@example.com.invalid')]);
    mockOrg.onRequest('PATCH', PATCH_URL, () => [{ id: '005X', success: true, errors: [] }]);

    const { logs, warnings, exitCode } = await runCommand(Unmask, ['--options', optionsFile], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Users not found: y@test.org']);
    expect(mockOrg.soql).to.deep.equal([
      "SELECT Id, Username, Email FROM User WHERE IsActive = true AND Username IN ('x@test.org','y@test.org')",
    ]);
    expect(logs).to.include('x@test.org x@example.com.invalid => x@example.com');
    expect(logs).to.include('NOT Found:');
    expect(logs).to.include('\ty@test.org');
  });

  it('matches the --options sandbox key against an alias of the org username', async () => {
    const stateAggregator = await StateAggregator.getInstance();
    const realGetAll = stateAggregator.aliases.getAll.bind(stateAggregator.aliases);
    $$.SANDBOX.stub(stateAggregator.aliases, 'getAll').callsFake(((username?: string) =>
      username === mockOrg.testData.username ? ['MySandbox'] : realGetAll(username as string)) as unknown as typeof stateAggregator.aliases.getAll);
    await fs.writeFile(
      optionsFile,
      JSON.stringify({
        userQuery: 'SELECT Id, Username, Email FROM User',
        sandboxes: [
          ['OTHER', ['other@test.org']],
          ['mysandbox', ['x@test.org']],
        ],
      })
    );
    mockOrg.onQuery(/FROM User/, [user('005X', 'x@test.org', 'x@example.com')]);

    const { exitCode, warnings } = await runCommand(Unmask, ['--options', optionsFile], $$, mockOrg);
    expect(warnings).to.deep.equal([]);

    expect(exitCode).to.equal(0);
    expect(mockOrg.soql).to.deep.equal(["SELECT Id, Username, Email FROM User WHERE Username IN ('x@test.org')"]);
  });

  it('errors when the options file has no users for the org', async () => {
    await fs.writeFile(optionsFile, JSON.stringify({ sandboxes: [['OTHER', ['other@test.org']]] }));

    const { warnings, exitCode } = await runCommand(Unmask, ['--options', optionsFile], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['No usernames specified.']);
    expect(mockOrg.soql).to.have.length(0);
  });

  it('errors when no users are specified at all', async () => {
    const { warnings, exitCode } = await runCommand(Unmask, [], $$, mockOrg);
    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['No usernames specified.']);
  });

  it('creates a default options file when --options does not exist, and exits without running', async () => {
    expect(await Utils.pathExists(optionsFile)).to.be.false;
    const { warnings, exitCode } = await runCommand(Unmask, ['--options', optionsFile], $$, mockOrg);
    expect(exitCode).to.equal(0);
    expect(warnings).to.deep.equal([]);
    const saved = JSON.parse((await Utils.readFile(path.resolve(optionsFile)))!);
    expect(saved.userQuery).to.equal('SELECT Id, username, IsActive, Email FROM User');
    expect(saved.sandboxes.map((s: any[]) => s[0])).to.deep.equal(['SNDBX1', 'SNDBX2', 'SNDBX3']);
  });

  it('still accepts the deprecated -f/--userFile aliases for --options', async () => {
    for (const alias of ['-f', '--userFile']) {
      await Utils.deleteFile(optionsFile);
      const { exitCode } = await runCommand(Unmask, [alias, optionsFile], $$, mockOrg);
      expect(exitCode, alias).to.equal(0);
      expect(await Utils.pathExists(optionsFile), alias).to.be.true;
    }
  });

  it('reports an error when the patch request fails', async () => {
    mockOrg.onQuery(/FROM User/, [user('005A', 'a@test.org', 'a@example.com.invalid')]);
    mockOrg.onRequest('PATCH', PATCH_URL, () => {
      throw new Error('server exploded');
    });

    const { warnings, exitCode } = await runCommand(Unmask, ['-l', 'a@test.org'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include('server exploded');
  });

  it('accepts plain string errors in a failed save result', async () => {
    mockOrg.onQuery(/FROM User/, [user('005A', 'a@test.org', 'a@example.com.invalid')]);
    mockOrg.onRequest('PATCH', PATCH_URL, () => [{ id: '005A', success: false, errors: ['plain text'] }]);

    const { warnings, result } = await runCommand(Unmask, ['-l', 'a@test.org'], $$, mockOrg);

    expect(warnings).to.deep.equal(['Failed to unmask a@test.org: plain text']);
    expect((result as any).failed).to.deep.equal([{ username: 'a@test.org', error: 'plain text' }]);
  });

  it('splits more than 200 masked users over several requests', async () => {
    const users = Array.from({ length: 201 }, (_, i) => user(`005${i}`, `u${i}@test.org`, `u${i}@example.com.invalid`));
    mockOrg.onQuery(/FROM User/, users);
    mockOrg.onRequest('PATCH', PATCH_URL, (req: any) =>
      (JSON.parse(req.body as string).records as any[]).map((r) => ({ id: r.id, success: true, errors: [] }))
    );

    const { result, exitCode } = await runCommand(Unmask, ['-l', users.map((u) => u.Username).join(',')], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(patchBodies().map((b) => b.records.length)).to.deep.equal([200, 1]);
    expect((result as any).unmasked).to.have.length(201);
  });
});
