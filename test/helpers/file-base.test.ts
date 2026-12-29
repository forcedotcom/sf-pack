import { promises as fs } from 'node:fs';
import path from 'node:path';
import { expect } from 'chai';
import { FileBase } from '../../src/helpers/file-base.js';
import Utils, { RestResult } from '../../src/helpers/utils.js';
import Setup from './setup.js';
import { MockOrg, MockTestContext } from './mock-org.js';
import { runCommand } from './command-test.js';

// Concrete command used to drive the abstract FileBase
class TestFileCommand extends FileBase {
  public static seen: any[] = [];
  public static preRunCalls = 0;
  public static failIds = new Set<string>();
  public static snapshot: Record<string, unknown> = {};

  public static reset(): void {
    TestFileCommand.seen = [];
    TestFileCommand.preRunCalls = 0;
    TestFileCommand.failIds = new Set<string>();
    TestFileCommand.snapshot = {};
  }

  protected async preRun(): Promise<any> {
    TestFileCommand.preRunCalls++;
    return Promise.resolve();
  }

  protected async parseFlags(): Promise<void> {
    this.flags = (await this.parse(TestFileCommand))?.flags;
    return Promise.resolve();
  }

  protected doFileAction(record: object): Promise<RestResult> {
    TestFileCommand.seen.push({ counter: this.counter, record });
    TestFileCommand.snapshot = {
      records: this.records,
      columns: this.columns,
      filesPath: this.filesPath,
      metadataType: this.metadataType,
      metadataName: this.metadataName,
      hasClient: this.sfClient != null,
    };
    const id = (record as any).Id as string;
    if (TestFileCommand.failIds.has(id)) {
      this.errors.push(`failed: ${id}`);
    }
    return Promise.resolve(new RestResult());
  }
}

// Uses the default parseFlags / preRun implementations
class BareFileCommand extends FileBase {
  public static ids: string[] = [];

  protected doFileAction(record: object): Promise<RestResult> {
    BareFileCommand.ids.push((record as any).Id as string);
    return Promise.resolve(new RestResult());
  }
}

describe('FileBase Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('file-base');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let dir: string;
  let csv: string;

  beforeEach(async () => {
    TestFileCommand.reset();
    mockOrg = new MockOrg($$);
    await mockOrg.init();
    dir = Setup.suiteTmp('file-base');
    await Utils.mkDirPath(dir);
    csv = path.join(dir, 'records.csv');
    await fs.writeFile(csv, '"Id","PathOnClient"\n"001","a.txt"\n"002","b.txt"\n"003","c.txt"\n');
  });

  afterEach(async () => {
    await Utils.deleteDirectory(dir);
  });

  it('calls doFileAction for every CSV record using ContentVersion by default', async () => {
    const { logs, warnings, exitCode } = await runCommand(TestFileCommand, ['-r', csv], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal(['Done.']);
    expect(TestFileCommand.preRunCalls).to.equal(1);
    expect(TestFileCommand.seen).to.deep.equal([
      { counter: 1, record: { Id: '001', PathOnClient: 'a.txt' } },
      { counter: 2, record: { Id: '002', PathOnClient: 'b.txt' } },
      { counter: 3, record: { Id: '003', PathOnClient: 'c.txt' } },
    ]);
    expect(TestFileCommand.snapshot).to.deep.equal({
      records: csv,
      columns: null,
      filesPath: undefined,
      metadataType: 'ContentVersion',
      metadataName: 'ContentVersion.VersionData',
      hasClient: true,
    });
  });

  it('uses the metadata type, columns and files path flags', async () => {
    const { warnings, exitCode } = await runCommand(
      TestFileCommand,
      ['-r', csv, '-m', 'Attachment', '-c', 'Id,Name', '-f', dir],
      $$,
      mockOrg
    );
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(TestFileCommand.snapshot).to.deep.include({
      columns: ['Id', 'Name'],
      filesPath: dir,
      metadataType: 'Attachment',
      metadataName: 'Attachment.Body',
    });
  });

  it('errors on an unknown metadata type before processing anything', async () => {
    const { warnings, exitCode } = await runCommand(TestFileCommand, ['-r', csv, '-m', 'Bogus'], $$, mockOrg);
    expect(warnings).to.deep.equal(['MetaDataInfo not found for: Bogus.']);
    expect(exitCode).to.equal(1);
    expect(TestFileCommand.preRunCalls).to.equal(0);
    expect(TestFileCommand.seen).to.have.length(0);
  });

  it('errors when the records file does not exist', async () => {
    const missing = path.join(dir, 'missing.csv');
    const { warnings, exitCode } = await runCommand(TestFileCommand, ['-r', missing], $$, mockOrg);
    expect(warnings).to.deep.equal([`Path does not exists: ${missing}.`]);
    expect(exitCode).to.equal(1);
    expect(TestFileCommand.seen).to.have.length(0);
  });

  it('errors when the files path does not exist', async () => {
    const missing = path.join(dir, 'nofolder');
    const { warnings, exitCode } = await runCommand(TestFileCommand, ['-r', csv, '-f', missing], $$, mockOrg);
    expect(warnings).to.deep.equal([`Path does not exists: ${missing}.`]);
    expect(exitCode).to.equal(1);
    expect(TestFileCommand.seen).to.have.length(0);
  });

  it('processes all records, then lists the failures and exits 1', async () => {
    TestFileCommand.failIds = new Set(['001', '003']);
    const { logs, warnings, exitCode } = await runCommand(TestFileCommand, ['-r', csv], $$, mockOrg);
    expect(TestFileCommand.seen).to.have.length(3);
    expect(logs).to.deep.equal(['The following records failed:', 'failed: 001', 'failed: 003', 'Done.']);
    expect(warnings).to.deep.equal(['Upload Failed']);
    expect(exitCode).to.equal(1);
  });

  it('stops at the first failure with --allornothing', async () => {
    TestFileCommand.failIds = new Set(['001', '003']);
    const { logs, warnings, exitCode } = await runCommand(TestFileCommand, ['-r', csv, '-a'], $$, mockOrg);
    expect(TestFileCommand.seen).to.have.length(1);
    expect(logs).to.deep.equal(['The following records failed:', 'failed: 001', 'Done.']);
    expect(warnings).to.deep.equal(['Upload Failed']);
    expect(exitCode).to.equal(1);
  });

  it('works with the default parseFlags and preRun', async () => {
    BareFileCommand.ids = [];
    const { warnings, exitCode } = await runCommand(BareFileCommand, ['-r', csv], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(BareFileCommand.ids).to.deep.equal(['001', '002', '003']);
  });
});
