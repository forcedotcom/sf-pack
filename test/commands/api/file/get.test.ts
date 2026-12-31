import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import FileGet from '../../../../src/commands/api/file/get.js';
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

  const gets = () => mockOrg.connectionRequests.filter((c) => (c.method ?? 'GET') === 'GET' && String(c.url ?? c).includes('/sobjects/'));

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
    mockOrg.onRequest('GET', new RegExp(`${ID1}/VersionData$`), () => Buffer.from('first'));
    mockOrg.onRequest('GET', new RegExp(`${ID2}/VersionData$`), () => Buffer.from('second'));

    const { logs, warnings, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(gets().map((c) => String(c.url ?? c).replace(/\/v[\d.]+\//, '/vX/'))).to.deep.equal([
      `${mockOrg.instanceUrl}/services/data/vX/sobjects/ContentVersion/${ID1}/VersionData`,
      `${mockOrg.instanceUrl}/services/data/vX/sobjects/ContentVersion/${ID2}/VersionData`,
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
    mockOrg.onRequest('GET', /VersionData$/, () => Buffer.from('data'));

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
    mockOrg.onRequest('GET', /VersionData$/, () => Buffer.from('data'));

    const { logs, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir, '-e', 'FileExtension'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(await fs.readdir(filesDir)).to.have.members([ID1]);
    expect(logs).to.include(`Error: the column named 'FileExtension' does not exist.`);
    expect(logs.some((l) => l.includes('has no value'))).to.be.false;
  });

  it('downloads a different metadata type with -m', async () => {
    await fs.writeFile(csvPath, `Id\n00P000000000001AAA\n`);
    mockOrg.onRequest('GET', /Attachment\/00P000000000001AAA\/Body$/, () => Buffer.from('att'));

    const { exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir, '-m', 'Attachment'], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(String(gets()[0].url ?? gets()[0]).replace(/\/v[\d.]+\//, '/vX/')).to.equal(`${mockOrg.instanceUrl}/services/data/vX/sobjects/Attachment/00P000000000001AAA/Body`);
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
    mockOrg.onRequest('GET', /VersionData$/, () => {
      throw Object.assign(new Error('The requested resource does not exist'), { errorCode: 'NOT_FOUND' });
    });

    const { logs, warnings, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['Download Failed']);
    expect(logs).to.include(`Error GETting: (1) ${ID1} (NOT_FOUND) => The requested resource does not exist`);
    expect(await fs.readdir(filesDir)).to.deep.equal([]);
  });

  it('returns the ids and files written', async () => {
    await fs.writeFile(csvPath, `Id,Title
${ID1},One
${ID2},Two
`);
    mockOrg.onRequest('GET', new RegExp(`${ID1}/VersionData$`), () => Buffer.from('first'));
    mockOrg.onRequest('GET', new RegExp(`${ID2}/VersionData$`), () => Buffer.from('second'));

    const { result, exitCode } = await runCommand(FileGet, ['-r', csvPath, '-f', filesDir], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(result).to.deep.equal({
      ids: [ID1, ID2],
      files: [path.join(filesDir, ID1), path.join(filesDir, ID2)],
      errors: [],
    });
  });
});
