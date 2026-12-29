import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import Get from '../../../src/commands/api/get.js';
import { RestAction } from '../../../src/helpers/utils.js';
import Setup from '../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

const ID1 = '001000000000001AAA';
const ID2 = '001000000000002AAA';

describe('api get Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('api-get');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  const outDir = Setup.suiteTmp('api-get');

  const gets = () => mockOrg.restCalls.filter((c) => c.action === RestAction.GET && c.url.includes('/sobjects/'));

  beforeEach(async () => {
    await fs.rm(outDir, { recursive: true, force: true });
    await fs.mkdir(outDir, { recursive: true });
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  after(async () => {
    await fs.rm(outDir, { recursive: true, force: true });
  });

  it('writes the JSON body of each id to the {Id} file pattern', async () => {
    mockOrg.onRest(RestAction.GET, /\/sobjects\/Account\/(\w+)\/$/, (url: string) => ({
      Id: url.match(/Account\/(\w+)\//)![1],
      Name: 'Acme',
    }));

    const { warnings, exitCode } = await runCommand(
      Get,
      ['-m', 'Account', '-i', `${ID1},${ID2}`, '-f', path.join(outDir, '{Id}.json')],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(gets().map((c) => c.url)).to.deep.equal([
      `${mockOrg.baseUrl}/sobjects/Account/${ID1}/`,
      `${mockOrg.baseUrl}/sobjects/Account/${ID2}/`,
    ]);
    expect(JSON.parse(await fs.readFile(path.join(outDir, `${ID1}.json`), 'utf8'))).to.deep.equal({
      Id: ID1,
      Name: 'Acme',
    });
    expect(JSON.parse(await fs.readFile(path.join(outDir, `${ID2}.json`), 'utf8')).Id).to.equal(ID2);
  });

  it('writes binary field content untouched', async () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255]);
    mockOrg.onRest(RestAction.GET, /ContentVersion\/\w+\/VersionData\/$/, bytes);

    const { exitCode } = await runCommand(
      Get,
      ['-m', 'ContentVersion.VersionData', '-i', '068000000000001AAA', '-f', path.join(outDir, '{Id}.pdf')],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(0);
    expect(gets()[0].url).to.equal(`${mockOrg.baseUrl}/sobjects/ContentVersion/068000000000001AAA/VersionData/`);
    expect(await fs.readFile(path.join(outDir, '068000000000001AAA.pdf'))).to.deep.equal(bytes);
  });

  it('reads the ids from a file and uses the tooling API with -t', async () => {
    const idsFile = path.join(outDir, 'ids.txt');
    await fs.writeFile(idsFile, `${ID1}, ${ID2}\n`);
    mockOrg.onRest(RestAction.GET, /\/tooling\/sobjects\/ApexClass\//, { Name: 'Foo' });

    const { exitCode } = await runCommand(
      Get,
      ['-t', '-m', 'ApexClass', '-i', idsFile, '-f', path.join(outDir, '{Id}.json')],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(0);
    expect(gets().map((c) => c.url)).to.deep.equal([
      `${mockOrg.baseUrl}/tooling/sobjects/ApexClass/${ID1}/`,
      `${mockOrg.baseUrl}/tooling/sobjects/ApexClass/${ID2}/`,
    ]);
    expect((await fs.readdir(outDir)).sort()).to.deep.equal([`${ID1}.json`, `${ID2}.json`, 'ids.txt'].sort());
  });

  it('reports a failed GET as an error and writes nothing', async () => {
    mockOrg.onRest(RestAction.GET, /\/sobjects\/Account\//, 'NOT_FOUND', { code: 404 });

    const { warnings, exitCode } = await runCommand(
      Get,
      ['-m', 'Account', '-i', ID1, '-f', path.join(outDir, '{Id}.json')],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include('404');
    expect(await fs.readdir(outDir)).to.deep.equal([]);
  });
});
