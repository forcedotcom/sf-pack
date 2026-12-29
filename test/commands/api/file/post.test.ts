import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import FilePost from '../../../../src/commands/api/file/post.js';
import Utils, { RestAction, RestResult } from '../../../../src/helpers/utils.js';
import Constants from '../../../../src/helpers/constants.js';
import { SfClient } from '../../../../src/helpers/sf-client.js';
import Setup from '../../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';

describe('api file post Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('api-file-post');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  const dir = Setup.suiteTmp('api-file-post');
  const csvPath = path.join(dir, 'records.csv');
  const file1 = path.join(dir, 'one.txt');
  const file2 = path.join(dir, 'two.txt');

  const insertOk = (n = { value: 0 }) =>
    mockOrg.onRequest('POST', /\/sobjects\/ContentVersion\/?$/, () => {
      n.value++;
      return { id: `06800000000000${n.value}AAA`, success: true, errors: [] };
    });
  const bodies = () => mockOrg.connectionRequests.map((r) => JSON.parse(r.body as string));

  beforeEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file1, 'hello one');
    await fs.writeFile(file2, 'hello two');
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('inserts a ContentVersion per CSV row with the base64 file body', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData,Title\none.txt,${file1},One\ntwo.txt,${file2},Two\n`);
    insertOk();

    const { logs, warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal(['(1) wrote: 068000000000001AAA', '(2) wrote: 068000000000002AAA', 'Done.']);
    expect(bodies()).to.deep.equal([
      { PathOnClient: 'one.txt', VersionData: Buffer.from('hello one').toString('base64'), Title: 'One' },
      { PathOnClient: 'two.txt', VersionData: Buffer.from('hello two').toString('base64'), Title: 'Two' },
    ]);
  });

  it('sends only the columns named with -c', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData,Title,Extra\none.txt,${file1},One,x\n`);
    insertOk();

    const { exitCode } = await runCommand(
      FilePost,
      ['-r', csvPath, '-c', 'PathOnClient,VersionData'],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(0);
    expect(bodies()).to.deep.equal([
      { PathOnClient: 'one.txt', VersionData: Buffer.from('hello one').toString('base64') },
    ]);
  });

  it('removes the Id and FileType columns when no -c is given', async () => {
    await fs.writeFile(csvPath, `Id,FileType,PathOnClient,VersionData\n068000000000001AAA,TEXT,one.txt,${file1}\n`);
    insertOk();

    const { exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(bodies()).to.deep.equal([
      { PathOnClient: 'one.txt', VersionData: Buffer.from('hello one').toString('base64') },
    ]);
  });

  it('errors when a requested column is not in the CSV', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData\none.txt,${file1}\n`);
    insertOk();

    const { warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath, '-c', 'Nope'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings[0]).to.include("The specified column/field ('Nope') does not exist in CSV record");
    expect(mockOrg.connectionRequests).to.have.length(0);
  });

  it('collects an error for a row without a file path and fails the upload', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData,Title\none.txt,,One\ntwo.txt,${file2},Two\n`);
    insertOk();

    const { logs, warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Upload Failed']);
    expect(logs).to.include('The following records failed:');
    expect(logs.some((l) => l.startsWith('No file path found for record:'))).to.be.true;
    // second row is still uploaded
    expect(mockOrg.connectionRequests).to.have.length(1);
  });

  it('stops at the first failure with -a', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData,Title\none.txt,,One\ntwo.txt,${file2},Two\n`);
    insertOk();

    const { exitCode, warnings } = await runCommand(FilePost, ['-r', csvPath, '-a'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Upload Failed']);
    expect(mockOrg.connectionRequests).to.have.length(0);
  });

  it('errors when the file referenced by a row does not exist', async () => {
    const missing = path.join(dir, 'missing.txt');
    await fs.writeFile(csvPath, `PathOnClient,VersionData\nmissing.txt,${missing}\n`);

    const { warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal([`Path does not exists: ${missing}.`]);
  });

  it('records an exception thrown by the insert as a failed row', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData\none.txt,${file1}\n`);
    mockOrg.onRequest('POST', /\/sobjects\/ContentVersion/, () => {
      throw new Error('boom');
    });

    const { logs, warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Upload Failed']);
    expect(logs).to.include(`(1) FAILED: ${file1}`);
    expect(logs.some((l) => l.includes('Exception: boom'))).to.be.true;
  });

  it('uses a multipart POST for files over the size limit', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData,Title\none.txt,${file1},One\n`);
    $$.SANDBOX.stub(Utils, 'getPathStat').resolves({ size: Constants.CONTENT_VERSION_MAX_SIZE + 1 });
    mockOrg.onRest(RestAction.POST, /\/sobjects\/ContentVersion\/$/, { id: '068000000000099AAA', success: true }, {
      code: 201,
    });

    const { logs, warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('(1) wrote: 068000000000099AAA');
    expect(mockOrg.connectionRequests).to.have.length(0);
    const post = mockOrg.restCalls.find((c) => c.action === RestAction.POST);
    expect(post!.url).to.equal(`${mockOrg.baseUrl}/sobjects/ContentVersion/`);
    expect(JSON.stringify(post!.headers)).to.include('multipart/form-data');
  });

  it('does not put VersionData in the multipart record and reads the file only for the binary part', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData,Title\none.txt,${file1},One\n`);
    $$.SANDBOX.stub(Utils, 'getPathStat').resolves({ size: Constants.CONTENT_VERSION_MAX_SIZE + 1 });
    const readSpy = $$.SANDBOX.spy(Utils, 'readFile');
    const multipart = $$.SANDBOX.stub(SfClient.prototype, 'postObjectMultipart').callsFake(() => {
      const result = new RestResult();
      result.id = '068000000000098AAA';
      return Promise.resolve(result);
    });

    const { logs, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.include('(1) wrote: 068000000000098AAA');
    expect(multipart.calledOnce).to.be.true;
    const [objectName, record, fileName, filePath] = multipart.firstCall.args;
    expect(objectName).to.equal('ContentVersion');
    expect(record).to.deep.equal({ PathOnClient: 'one.txt', Title: 'One' });
    expect(record).to.not.have.property('VersionData');
    expect(fileName).to.equal('one.txt');
    expect(filePath).to.equal(file1);
    // no base64 read of the file
    expect(readSpy.getCalls().some((c) => c.args[0] === file1)).to.be.false;
  });

  it('reads the file only once for a regular insert', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData\none.txt,${file1}\n`);
    insertOk();
    const readSpy = $$.SANDBOX.spy(Utils, 'readFile');

    const { exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(readSpy.getCalls().filter((c) => c.args[0] === file1)).to.have.length(1);
  });

  it('reports a failed multipart POST', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData\none.txt,${file1}\n`);
    $$.SANDBOX.stub(Utils, 'getPathStat').resolves({ size: Constants.CONTENT_VERSION_MAX_SIZE + 1 });
    mockOrg.onRest(RestAction.POST, /\/sobjects\/ContentVersion\/$/, 'bad', { code: 400 });

    const { logs, warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Upload Failed']);
    expect(logs).to.include(`(1) FAILED: ${file1}`);
  });

  it('attempts the insert for a row the org rejects (success: false)', async () => {
    await fs.writeFile(csvPath, `PathOnClient,VersionData\none.txt,${file1}\n`);
    mockOrg.onRequest('POST', /\/sobjects\/ContentVersion/, () => ({
      success: false,
      errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'missing', fields: ['Title'] }],
    }));

    const { logs, warnings, exitCode } = await runCommand(FilePost, ['-r', csvPath], $$, mockOrg);

    expect(mockOrg.connectionRequests).to.have.length(1);
    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Upload Failed']);
    expect(logs).to.include(`(1) FAILED: ${file1}`);
    expect(logs.join(' ')).to.not.include('wrote: undefined');
  });
});
