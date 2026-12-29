import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import FileGet from '../../../../src/commands/api/file/get.js';
import { RestAction } from '../../../../src/helpers/utils.js';
import Setup from '../../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';

const ID1 = '068000000000001AAA';
const ID2 = '068000000000002AAA';

describe('api file get Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('api-file-get');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  const dir = Setup.suiteTmp('api-file-get');
  const filesDir = path.join(dir, 'files');
  const csvPath = path.join(dir, 'records.csv');

  const gets = () => mockOrg.restCalls.filter((c) => c.action === RestAction.GET && c.url.includes('/sobjects/'));

  beforeEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(filesDir, { recursive: true });
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('downloads the VersionData of each CSV row to <filespath>/<Id>', async () => {
    await fs.writeFile(csvPath, `Id,Title\n${ID1},One\n${ID2},Two\n`);
    mockOrg.onRest(RestAction.GET, new RegExp(`${ID1}/VersionData/$`), Buffer.from('first'));
    mockOrg.onRest(RestAction.GET, new RegExp(`${ID2}/VersionData/$`), Buffer.from('second'));

    const { logs, warnings, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(gets().map((c) => c.url)).to.deep.equal([
      `${mockOrg.baseUrl}/sobjects/ContentVersion/${ID1}/VersionData/`,
      `${mockOrg.baseUrl}/sobjects/ContentVersion/${ID2}/VersionData/`,
    ]);
    expect(logs).to.deep.equal([
      `(1) wrote: ${path.join(filesDir, ID1)}`,
      `(2) wrote: ${path.join(filesDir, ID2)}`,
      'Done.',
    ]);
    expect(await fs.readFile(path.join(filesDir, ID1), 'utf8')).to.equal('first');
    expect(await fs.readFile(path.join(filesDir, ID2), 'utf8')).to.equal('second');
  });

  it('appends the extension from the -e column', async () => {
    await fs.writeFile(csvPath, `Id,FileExtension\n${ID1},pdf\n${ID2},\n`);
    mockOrg.onRest(RestAction.GET, /VersionData\/$/, Buffer.from('data'));

    const { logs, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir, '-e', 'FileExtension'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(await fs.readdir(filesDir)).to.have.members([`${ID1}.pdf`, ID2]);
    expect(logs).to.include(`Warning: the column named 'FileExtension' has no value for ${ID2}; no extension appended.`);
    expect(logs.some((l) => l.includes('does not exist'))).to.be.false;
  });

  it('reports a missing -e column differently from an empty value', async () => {
    await fs.writeFile(csvPath, `Id
${ID1}
`);
    mockOrg.onRest(RestAction.GET, /VersionData\/$/, Buffer.from('data'));

    const { logs, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir, '-e', 'FileExtension'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(await fs.readdir(filesDir)).to.have.members([ID1]);
    expect(logs).to.include(`Error: the column named 'FileExtension' does not exist.`);
    expect(logs.some((l) => l.includes('has no value'))).to.be.false;
  });

  it('downloads a different metadata type with -m', async () => {
    await fs.writeFile(csvPath, `Id\n00P000000000001AAA\n`);
    mockOrg.onRest(RestAction.GET, /Attachment\/00P000000000001AAA\/Body\/$/, Buffer.from('att'));

    const { exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir, '-m', 'Attachment'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(gets()[0].url).to.equal(`${mockOrg.baseUrl}/sobjects/Attachment/00P000000000001AAA/Body/`);
    expect(await fs.readFile(path.join(filesDir, '00P000000000001AAA'), 'utf8')).to.equal('att');
  });

  it('errors when the CSV has no Id column', async () => {
    await fs.writeFile(csvPath, `Title\nOne\n`);

    const { warnings, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['No Id column found in records file']);
    expect(gets()).to.have.length(0);
  });

  it('errors on an unknown metadata type', async () => {
    await fs.writeFile(csvPath, `Id\n${ID1}\n`);

    const { warnings, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-m', 'Account'], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['MetaDataInfo not found for: Account.']);
  });

  it('errors when the records file does not exist', async () => {
    const missing = path.join(dir, 'missing.csv');
    const { warnings, exitCode } = await runCommand(FileGet, ['-r', missing], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings.length).to.equal(1);
  });

  it('errors when the files path does not exist', async () => {
    await fs.writeFile(csvPath, `Id\n${ID1}\n`);
    // oclif directory flag validates existence
    const { warnings, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', path.join(dir, 'nope')], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings.length).to.equal(1);
  });

  it('fails the command when a download fails', async () => {
    await fs.writeFile(csvPath, `Id\n${ID1}\n`);
    mockOrg.onRest(RestAction.GET, /VersionData\/$/, 'NOT_FOUND', { code: 404 });

    const { warnings, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings[0]).to.include('404');
    expect(await fs.readdir(filesDir)).to.deep.equal([]);
  });
});
