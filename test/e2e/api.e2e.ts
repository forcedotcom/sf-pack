import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { describeRun, e2eConn, pathExists, removeTempProject, sfPack, tempProject } from './helpers/cli.js';

type QueryResult = { totalSize: number; done: boolean; records: Array<Record<string, unknown>> };
type GetResult = { ids: string[]; files: string[] };
type FileResult = { ids: string[]; files: string[]; errors: string[] };

// Every byte value 0..255, twice, so any text decoding/encoding corruption is detected
const binaryBuffer = (): Buffer => Buffer.from(Array.from({ length: 512 }, (_v, i) => i % 256));

/** Best effort: deletes the ContentDocuments of the given ContentVersion ids */
async function deleteDocumentsOfVersions(versionIds: string[]): Promise<void> {
  if (!versionIds.length) {
    return;
  }
  try {
    const conn = await e2eConn();
    const quoted = versionIds.map((id) => `'${id}'`).join(',');
    const res = await conn.query<{ ContentDocumentId: string }>(
      `SELECT ContentDocumentId FROM ContentVersion WHERE Id IN (${quoted})`
    );
    const docIds = [...new Set(res.records.map((r) => r.ContentDocumentId))];
    if (docIds.length) {
      await conn.sobject('ContentDocument').destroy(docIds);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.log(`cleanup of ContentDocuments failed: ${(err as Error).message}`);
  }
}

describe('e2e api query', () => {
  const suite = 'api-query';
  let createdAccountId: string | undefined;

  before(async function () {
    this.timeout(120_000);
    await tempProject(suite);
    const conn = await e2eConn();
    const existing = await conn.query('SELECT Id FROM Account LIMIT 1');
    if (existing.totalSize === 0) {
      const res = await conn.sobject('Account').create({ Name: 'sf-pack e2e account' });
      createdAccountId = res.id;
    }
  });

  after(async () => {
    if (createdAccountId) {
      await (await e2eConn()).sobject('Account').destroy(createdAccountId).catch(() => undefined);
    }
    await removeTempProject(suite);
  });

  it('returns totalSize and records', () => {
    const run = sfPack<QueryResult>(['api', 'query', '-q', 'SELECT Id, Name FROM Account LIMIT 5']);
    expect(run.status, describeRun(run)).to.equal(0);
    const result = run.json?.result;
    expect(result?.totalSize, describeRun(run)).to.be.greaterThan(0);
    expect(result?.records.length, describeRun(run)).to.be.greaterThan(0);
    expect(result?.records[0].Id, describeRun(run)).to.be.a('string');
  });

  it('url-encodes SOQL that contains + % & #', () => {
    const run = sfPack<QueryResult>(['api', 'query', '-q', "SELECT Id FROM Account WHERE Name LIKE 'a+b%&#'"]);
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.totalSize, describeRun(run)).to.equal(0);
  });

  it('fails with the Salesforce error code for an invalid field', () => {
    const run = sfPack(['api', 'query', '-q', 'SELECT NoSuchField__c FROM Account']);
    expect(run.status, describeRun(run)).to.equal(1);
    expect(run.json?.message, describeRun(run)).to.match(/INVALID_FIELD|No such column/);
  });

  it('fails for malformed SOQL', () => {
    const run = sfPack(['api', 'query', '-q', 'SELEKT Id FRUM Account']);
    expect(run.status, describeRun(run)).to.equal(1);
    expect(run.json?.message, describeRun(run)).to.match(/MALFORMED_QUERY|unexpected token/i);
  });
});

describe('e2e api get', () => {
  const suite = 'api-get';
  let dir: string;
  let accountId: string;
  let createdAccountId: string | undefined;
  let versionId: string;
  const versionIds: string[] = [];

  before(async function () {
    this.timeout(120_000);
    dir = await tempProject(suite);
    const conn = await e2eConn();
    const res = await conn.sobject('Account').create({ Name: 'sf-pack e2e get account' });
    createdAccountId = res.id;
    accountId = res.id as string;
    const cv = await conn.sobject('ContentVersion').create({
      Title: 'sf-pack e2e binary',
      PathOnClient: 'binary.bin',
      VersionData: binaryBuffer().toString('base64'),
    });
    versionId = cv.id as string;
    versionIds.push(versionId);
  });

  after(async function () {
    this.timeout(120_000);
    await deleteDocumentsOfVersions(versionIds);
    if (createdAccountId) {
      await (await e2eConn()).sobject('Account').destroy(createdAccountId).catch(() => undefined);
    }
    await removeTempProject(suite);
  });

  it('writes the record JSON to {Id}.json', async () => {
    const run = sfPack<GetResult>(['api', 'get', '-m', 'Account', '-i', accountId], { cwd: dir });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.ids, describeRun(run)).to.deep.equal([accountId]);
    expect(run.json?.result?.files, describeRun(run)).to.deep.equal([`${accountId}.json`]);
    const content = JSON.parse(await fs.readFile(path.join(dir, `${accountId}.json`), 'utf8')) as { Id: string };
    expect(content.Id).to.equal(accountId);
  });

  it('writes a blob field byte-identical', async () => {
    const out = path.join('out', '{Id}.bin');
    await fs.mkdir(path.join(dir, 'out'), { recursive: true }); // api get does not create the folder
    const run = sfPack<GetResult>(['api', 'get', '-m', 'ContentVersion.VersionData', '-i', versionId, '-f', out], {
      cwd: dir,
    });
    expect(run.status, describeRun(run)).to.equal(0);
    const written = await fs.readFile(path.join(dir, 'out', `${versionId}.bin`));
    expect(Buffer.compare(written, binaryBuffer())).to.equal(0);
  });

  it('gets tooling API records', async () => {
    const conn = await e2eConn();
    const cls = await conn.tooling.query<{ Id: string }>("SELECT Id FROM ApexClass WHERE Name = 'LeadTest'");
    const classId = cls.records[0].Id;
    const run = sfPack<GetResult>(['api', 'get', '-t', '-m', 'ApexClass', '-i', classId], { cwd: dir });
    expect(run.status, describeRun(run)).to.equal(0);
    const content = JSON.parse(await fs.readFile(path.join(dir, `${classId}.json`), 'utf8')) as { Id: string; Name: string };
    expect(content.Id).to.equal(classId);
    expect(content.Name).to.equal('LeadTest');
  });

  it('rejects blob field access with the tooling API', () => {
    const run = sfPack(['api', 'get', '-t', '-m', 'ApexClass.Body', '-i', accountId], { cwd: dir });
    expect(run.status, describeRun(run)).to.equal(1);
    expect(run.json?.message, describeRun(run)).to.contain('not supported with the tooling API');
  });

  it('fails for a non-existent id', () => {
    const run = sfPack(['api', 'get', '-m', 'Account', '-i', '001000000000000AAA'], { cwd: dir });
    expect(run.status, describeRun(run)).to.equal(1);
  });
});

describe('e2e api file post / get', () => {
  const suite = 'api-file';
  let dir: string;
  const versionIds: string[] = [];
  const textContent = 'plain text, with unicode éü and a newline\nsecond line\n';

  before(async function () {
    this.timeout(120_000);
    dir = await tempProject(suite);
    await fs.mkdir(path.join(dir, 'src-files'), { recursive: true });
    await fs.writeFile(path.join(dir, 'src-files', 'binary.bin'), binaryBuffer());
    await fs.writeFile(path.join(dir, 'src-files', 'text.txt'), textContent, 'utf8');
  });

  after(async function () {
    this.timeout(120_000);
    await deleteDocumentsOfVersions(versionIds);
    await removeTempProject(suite);
  });

  it('posts files then gets them back byte-identical', async function () {
    this.timeout(300_000);
    // Post
    await fs.writeFile(
      path.join(dir, 'records.csv'),
      [
        'Title,PathOnClient,VersionData',
        'sf-pack e2e binary,binary.bin,src-files/binary.bin',
        'sf-pack e2e text,text.txt,src-files/text.txt',
      ].join('\n')
    );
    const post = sfPack<FileResult>(['api', 'file', 'post', '-r', 'records.csv', '-c', 'Title,PathOnClient,VersionData'], {
      cwd: dir,
    });
    if (post.json?.result?.ids) {
      versionIds.push(...post.json.result.ids);
    }
    expect(post.status, describeRun(post)).to.equal(0);
    expect(post.json?.result?.ids.length, describeRun(post)).to.equal(2);
    expect(post.json?.result?.errors, describeRun(post)).to.deep.equal([]);

    // Query the created versions and build the CSV that api file get needs
    const conn = await e2eConn();
    const quoted = versionIds.map((id) => `'${id}'`).join(',');
    const res = await conn.query<{ Id: string; Title: string; FileExtension: string }>(
      `SELECT Id, Title, FileExtension FROM ContentVersion WHERE Id IN (${quoted})`
    );
    expect(res.totalSize).to.equal(2);
    await fs.writeFile(
      path.join(dir, 'versions.csv'),
      ['Id,FileExtension', ...res.records.map((r) => `${r.Id},${r.FileExtension}`)].join('\n')
    );

    // Get
    await fs.mkdir(path.join(dir, 'downloads'));
    const get = sfPack<FileResult>(['api', 'file', 'get', '-r', 'versions.csv', '-f', 'downloads', '-e', 'FileExtension'], {
      cwd: dir,
    });
    expect(get.status, describeRun(get)).to.equal(0);
    expect(get.json?.result?.files.length, describeRun(get)).to.equal(2);

    for (const r of res.records) {
      const downloaded = await fs.readFile(path.join(dir, 'downloads', `${r.Id}.${r.FileExtension}`));
      const original = await fs.readFile(
        path.join(dir, 'src-files', r.Title.endsWith('binary') ? 'binary.bin' : 'text.txt')
      );
      expect(Buffer.compare(downloaded, original), r.Title).to.equal(0);
    }
  });

  it('reports a failing CSV row and exits 1', async function () {
    this.timeout(120_000);
    await fs.writeFile(
      path.join(dir, 'bad.csv'),
      ['Title,PathOnClient,VersionData,FirstPublishLocationId', 'sf-pack e2e bad,text.txt,src-files/text.txt,notAnId'].join('\n')
    );
    const post = sfPack<FileResult>(['api', 'file', 'post', '-r', 'bad.csv'], { cwd: dir });
    expect(post.status, describeRun(post)).to.equal(1);
    expect(post.json?.message ?? post.stdout, describeRun(post)).to.contain('Upload Failed');
  });

  it('fails when the VersionData file does not exist', async function () {
    await fs.writeFile(
      path.join(dir, 'missing.csv'),
      ['Title,PathOnClient,VersionData', 'sf-pack e2e missing,nope.txt,src-files/nope.txt'].join('\n')
    );
    const post = sfPack<FileResult>(['api', 'file', 'post', '-r', 'missing.csv'], { cwd: dir });
    expect(post.status, describeRun(post)).to.equal(1);
    expect(post.json?.message, describeRun(post)).to.contain('does not exists');
  });
});

describe('e2e api eventlog', () => {
  const suite = 'api-eventlog';
  let dir: string;

  before(async () => {
    dir = await tempProject(suite);
  });

  after(async () => {
    await removeTempProject(suite);
  });

  it('creates a default options file when it is missing', async () => {
    const run = sfPack<{ optionsFileCreated: string }>(['api', 'eventlog', '--options', 'eventlog-options.json'], {
      cwd: dir,
    });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.contain('eventlog-options.json');
    expect(await pathExists(path.join(dir, 'eventlog-options.json'))).to.equal(true);
  });

  it('retrieves event log files, or returns nothing when the org has none', async function () {
    const conn = await e2eConn();
    const logs = await conn.query('SELECT Id FROM EventLogFile LIMIT 1');
    const optionsPath = path.join(dir, 'eventlog-options.json');
    const outDir = path.join(dir, 'logs');
    await fs.mkdir(outDir, { recursive: true });
    const soql = 'SELECT Id, EventType, LogFile, LogDate, LogFileLength FROM EventLogFile LIMIT 2';
    await fs.writeFile(optionsPath, JSON.stringify({ soqlQuery: soql, outputFolder: outDir }));

    const run = sfPack<{ files: string[]; errors: string[] }>(['api', 'eventlog', '--options', optionsPath], { cwd: dir });
    expect(run.status, describeRun(run)).to.equal(0);
    if (logs.totalSize === 0) {
      expect(run.json?.result, describeRun(run)).to.equal(undefined);
      // eslint-disable-next-line no-console
      console.log('note: org has no EventLogFile records; CSV download not exercised');
      this.skip();
    }
    expect(run.json?.result?.errors, describeRun(run)).to.deep.equal([]);
    expect(run.json?.result?.files.length, describeRun(run)).to.be.greaterThan(0);
    for (const file of run.json?.result?.files ?? []) {
      expect(await pathExists(file), file).to.equal(true);
    }
  });
});
