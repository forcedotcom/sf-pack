import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import EventLog from '../../../src/commands/api/eventlog.js';
import { RestAction } from '../../../src/helpers/utils.js';
import Setup from '../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

const SOQL = 'SELECT Id, EventType, LogFile, LogDate, LogFileLength FROM EventLogFile';
const ID1 = '0AT000000000001AAA';
const ID2 = '0AT000000000002AAA';
const CSV1 = 'EVENT_TYPE,TIMESTAMP\nContentTransfer,20260101\n';

describe('api eventlog Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('api-eventlog');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  const dir = Setup.suiteTmp('api-eventlog');
  const outDir = path.join(dir, 'out');
  const optionsPath = path.join(dir, 'eventlog-options.json');

  const queryResponse = (records: unknown[]) => ({ totalSize: records.length, done: true, records });
  const logFileCalls = () => mockOrg.restCalls.filter((c) => c.url.includes('/LogFile/'));

  beforeEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(optionsPath, JSON.stringify({ soqlQuery: SOQL, outputFolder: outDir }));
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('downloads each EventLogFile LogFile to <outputFolder>/<Id>.csv', async () => {
    mockOrg.onRest(
      RestAction.GET,
      /\/query\?q=/,
      queryResponse([
        { Id: ID1, LogFile: `/services/data/v60.0/sobjects/EventLogFile/${ID1}/LogFile`, LogFileLength: 40 },
        { Id: ID2, LogFile: `/services/data/v60.0/sobjects/EventLogFile/${ID2}/LogFile`, LogFileLength: 40 },
      ])
    );
    mockOrg.onRest(RestAction.GET, new RegExp(`/EventLogFile/${ID1}/LogFile/$`), CSV1, { contentType: 'text/csv' });
    mockOrg.onRest(RestAction.GET, new RegExp(`/EventLogFile/${ID2}/LogFile/$`), 'a,b\n1,2\n', {
      contentType: 'text/csv',
    });

    const { logs, warnings, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal([
      `Writing EventLogFile: ${path.join(outDir, `${ID1}.csv`)}`,
      `Writing EventLogFile: ${path.join(outDir, `${ID2}.csv`)}`,
      'Done.',
    ]);
    expect(await fs.readFile(path.join(outDir, `${ID1}.csv`), 'utf8')).to.equal(CSV1);
    expect(await fs.readFile(path.join(outDir, `${ID2}.csv`), 'utf8')).to.equal('a,b\n1,2\n');
    expect(mockOrg.restCalls.find((c) => c.url.includes('/query?q='))!.url).to.equal(
      `${mockOrg.baseUrl}/query?q=${encodeURIComponent(SOQL)}`
    );
  });

  it('skips log files with no data', async () => {
    mockOrg.onRest(
      RestAction.GET,
      /\/query\?q=/,
      queryResponse([{ Id: ID1, LogFile: '/x', LogFileLength: 0 }])
    );

    const { logs, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal([`The EventLog Id: ${ID1} has no data.`, 'Done.']);
    expect(logFileCalls()).to.have.length(0);
    expect(await fs.readdir(outDir)).to.deep.equal([]);
  });

  it('reports when the query returns no records', async () => {
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, queryResponse([]));

    const { logs, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal([
      'No EventLogFile records were returned by the query.',
      `SOQL: ${SOQL}`,
      'Done.',
    ]);
  });

  it('uses the default options (and query) when no options file is given', async () => {
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, queryResponse([]));

    const { logs, exitCode } = await runCommand(EventLog, [], $$, mockOrg);

    expect(exitCode).to.equal(0);
    const q = decodeURIComponent(mockOrg.restCalls.find((c) => c.url.includes('/query?q='))!.url.split('?q=')[1]);
    expect(q).to.equal(
      "SELECT Id, EventType, LogFile, LogDate, LogFileLength FROM EventLogFile WHERE LogDate>Yesterday AND EventType='ContentTransfer'"
    );
    expect(logs[1]).to.equal(`SOQL: ${q}`);
  });

  it('reports a failed query with the SOQL and the response', async () => {
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, 'INVALID_TYPE', { code: 400 });

    const { logs, warnings, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(logs).to.deep.equal([`SOQL: ${SOQL}`, 'Done.']);
    expect(JSON.parse(warnings[0]).code).to.equal(400);
  });

  it('requires the LogFile attribute in the query result', async () => {
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, queryResponse([{ Id: ID1, LogFileLength: 5 }]));

    const { logs, warnings, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['The EventLogFile SOQL query must specify the LogFile attribute.']);
    expect(logs).to.include(`SOQL: ${SOQL}`);
  });

  it('requires the Id attribute in the query result', async () => {
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, queryResponse([{ LogFile: '/x', LogFileLength: 5 }]));

    const { warnings, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.deep.equal(['The EventLogFile SOQL query must specify the Id attribute.']);
  });

  it('continues with the remaining log files when one download fails', async () => {
    mockOrg.onRest(
      RestAction.GET,
      /\/query\?q=/,
      queryResponse([
        { Id: ID1, LogFile: '/x', LogFileLength: 5 },
        { Id: ID2, LogFile: '/y', LogFileLength: 5 },
      ])
    );
    mockOrg.onRest(RestAction.GET, new RegExp(`/EventLogFile/${ID1}/LogFile/$`), 'NOT_FOUND', { code: 404 });
    mockOrg.onRest(RestAction.GET, new RegExp(`/EventLogFile/${ID2}/LogFile/$`), CSV1, { contentType: 'text/csv' });

    const { logs, warnings, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include(ID1);
    expect(warnings[0]).to.include('404');
    expect(logs).to.include(`Writing EventLogFile: ${path.join(outDir, `${ID2}.csv`)}`);
    expect(await fs.readdir(outDir)).to.deep.equal([`${ID2}.csv`]);
  });

  it('creates the default options file and does no work when --options does not exist', async () => {
    const missing = path.join(dir, 'missing-eventlog-options.json');
    const { logs, warnings, exitCode } = await runCommand(EventLog, ['--options', missing], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include(`Created default options file: ${missing}. Update it and re-run the command.`);
    expect(JSON.parse(await fs.readFile(missing, 'utf8'))).to.be.an('object');
    expect(mockOrg.restCalls).to.deep.equal([]);
    expect(mockOrg.soql).to.deep.equal([]);
    expect(await fs.readdir(outDir)).to.deep.equal([]);
  });

  it('does not use -o for the options flag (reserved for target-org)', () => {
    expect(EventLog.flags.options.char).to.be.undefined;
  });

  it('fails the command when a LogFile download fails', async () => {
    mockOrg.onRest(RestAction.GET, /\/query\?q=/, queryResponse([{ Id: ID1, LogFile: '/x', LogFileLength: 5 }]));
    mockOrg.onRest(RestAction.GET, /\/LogFile\/$/, 'NOT_FOUND', { code: 404 });

    const { warnings, exitCode } = await runCommand(EventLog, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(warnings[0]).to.include('404');
    expect(await fs.readdir(outDir)).to.deep.equal([]);
  });
});
