import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import sinon from 'sinon';
import { Config } from '@oclif/core';
import { Org, Connection, SfError } from '@salesforce/core';
import { Ux } from '@salesforce/sf-plugins-core';
import { DeltaOptions } from '../../src/helpers/delta-options.js';
import { ConditionalError, CommandBase } from '../../src/helpers/command-base.js';
import Utils from '../../src/helpers/utils.js';
import { Office } from '../../src/helpers/office.js';
import Setup from './setup.js';
import { MockOrg, MockTestContext } from './mock-org.js';

export class TestError extends Error {}
export class TestCommand extends CommandBase {
  public get testOrg(): Org {
    return this.org!;
  }

  public get testOrgAlias(): string {
    return this.orgAlias!;
  }

  public get testOrgId(): string {
    return this.orgId!;
  }

  public get testConnection(): Connection {
    return this.connection!;
  }

  public get testUX(): Ux {
    return this.UX;
  }

  public testRaiseError(message?: string): ConditionalError {
    let error: ConditionalError = null as unknown as ConditionalError;
    try {
      this.raiseError(message!);
    } catch (ex) {
      error = ex as ConditionalError;
    }
    return error;
  }

  public testErrorHandler(error: Error, throwEr: boolean): void {
    this.errorHandler(error, throwEr);
  }

  protected runInternal(): Promise<void> {
    return undefined as unknown as Promise<void>;
  }
}

export class FailingCommand extends CommandBase {
  public constructor(private readonly failure: unknown, argv: string[] = []) {
    super(argv, new Config(null as unknown as ConstructorParameters<typeof Config>[0]));
  }

  protected runInternal(): Promise<void> {
    // The failure is deliberately not always an Error
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    return Promise.reject(this.failure);
  }
}

class OptionsCommand extends CommandBase {
  public load(optionsPath: string): Promise<DeltaOptions | null> {
    return this.loadOptionsFile(DeltaOptions, optionsPath);
  }
  protected runInternal(): Promise<void> {
    return Promise.resolve();
  }
}

describe('CommandBase.loadOptionsFile Tests', () => {
  const suite = 'command-base-options';
  let command: OptionsCommand;
  let log: sinon.SinonStub;
  beforeEach(async () => {
    await Setup.makeSuiteTmp(suite);
    command = new OptionsCommand([], new Config(null as unknown as ConstructorParameters<typeof Config>[0]));
    log = sinon.stub(Ux.prototype, 'log');
  });
  afterEach(async () => {
    sinon.restore();
    await Setup.removeSuiteTmp(suite);
  });

  it('writes the default file, returns null and logs when the file is missing', async () => {
    const optionsPath = Setup.suiteTmp(suite, 'options.json');
    const result = await command.load(optionsPath);
    expect(result).to.be.null;
    expect(await Utils.pathExists(optionsPath)).to.be.true;
    expect(log.calledWith(`Created default options file: ${optionsPath}. Update it and re-run the command.`)).to.be.true;
  });

  it('returns the loaded options when the file exists', async () => {
    const optionsPath = Setup.suiteTmp(suite, 'options.json');
    await fs.writeFile(optionsPath, JSON.stringify({ source: 'my-source', destination: 'my-dest' }));
    const result = await command.load(optionsPath);
    expect(result).to.be.instanceOf(DeltaOptions);
    expect(result!.source).to.equal(Utils.normalizePath('my-source'));
    expect(result!.destination).to.equal(Utils.normalizePath('my-dest'));
    expect(log.called).to.be.false;
  });
});

class HelpersCommand extends CommandBase {
  public reportPath(reportPath: string | undefined, defaultPath: string): string {
    return this.resolveReportPath(reportPath, defaultPath);
  }
  public waitForTests(jobId: string | null, maxSeconds: number, onRemaining?: (count: number) => void): Promise<void> {
    return this.waitForApexTests(jobId, maxSeconds, onRemaining);
  }
  public workbook(workbookMap: Map<string, string[][]>, reportPath: string, message?: string): void {
    this.writeWorkbook(workbookMap, reportPath, message);
  }
  protected runInternal(): Promise<void> {
    return Promise.resolve();
  }
}

describe('CommandBase shared helper Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let command: HelpersCommand;
  let log: sinon.SinonStub;
  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    command = new HelpersCommand([], new Config(null as unknown as ConstructorParameters<typeof Config>[0]));
    command.org = await mockOrg.init();
    log = sinon.stub(Ux.prototype, 'log');
  });
  afterEach(() => {
    sinon.restore();
  });

  describe('resolveReportPath', () => {
    it('resolves the flag value and replaces every {ORG}', () => {
      const user = mockOrg.testData.username;
      expect(command.reportPath('out/{ORG}-{ORG}.xlsx', 'Default-{ORG}.xlsx')).to.equal(
        path.resolve(`out/${user}-${user}.xlsx`)
      );
    });
    it('uses the default when no flag value is given', () => {
      expect(command.reportPath(undefined, 'Default-{ORG}.xlsx')).to.equal(
        path.resolve(`Default-${mockOrg.testData.username}.xlsx`)
      );
    });
    it('replaces {ORG} with an empty string without an org', () => {
      command.org = undefined;
      expect(command.reportPath('', 'Default-{ORG}.xlsx')).to.equal(path.resolve('Default-.xlsx'));
    });
  });

  describe('waitForApexTests', () => {
    it('returns once no tests are running, reporting each remaining count', async () => {
      const counts = [2, 1, 0];
      mockOrg.onQuery(/FROM ApexTestQueueItem/, () => new Array<unknown>(counts.shift() ?? 0).fill({ ApexClassId: '01p' }));
      const remaining: number[] = [];
      await command.waitForTests(null, 0, (count) => remaining.push(count));
      expect(remaining).to.deep.equal([2, 1]);
      expect(counts).to.deep.equal([]);
    });
    it('errors when tests are still running after the limit', async () => {
      mockOrg.onQuery(/FROM ApexTestQueueItem/, [{ ApexClassId: '01p' }, { ApexClassId: '01q' }]);
      let error: Error | undefined;
      try {
        await command.waitForTests(null, 1);
      } catch (err) {
        error = err as Error;
      }
      expect(error).to.be.instanceOf(ConditionalError);
      expect(error?.message).to.equal('2 Apex Test(s) are still executing - please try again later.');
    });
  });

  describe('writeWorkbook', () => {
    it('logs the message with the path, then writes the workbook', () => {
      const write = sinon.stub(Office, 'writeXlxsWorkbook');
      const workbookMap = new Map([['Sheet', [['a']]]]);
      command.workbook(workbookMap, 'report.xlsx', 'Writing Report');
      expect(log.calledOnceWith('Writing Report: report.xlsx')).to.be.true;
      expect(write.calledOnceWith(workbookMap, 'report.xlsx')).to.be.true;
    });
    it('only writes when there is no message', () => {
      const write = sinon.stub(Office, 'writeXlxsWorkbook');
      command.workbook(new Map(), 'report.xlsx');
      expect(log.called).to.be.false;
      expect(write.calledOnce).to.be.true;
    });
  });
});

class ResultCommand extends CommandBase<{ value: number }> {
  public static optionsPath = '';
  protected async runInternal(): Promise<{ value: number } | undefined> {
    if (ResultCommand.optionsPath) {
      const options = await this.loadOptionsFile(DeltaOptions, ResultCommand.optionsPath);
      if (!options) {
        return undefined;
      }
    }
    return { value: 42 };
  }
}

describe('CommandBase run() result Tests', () => {
  const suite = 'command-base-result';
  const config = (): Config => new Config(null as unknown as ConstructorParameters<typeof Config>[0]);
  let exitCode: typeof process.exitCode;
  beforeEach(async () => {
    exitCode = process.exitCode;
    await Setup.makeSuiteTmp(suite);
    sinon.stub(Ux.prototype, 'log');
    sinon.stub(CommandBase.prototype, 'log');
  });
  afterEach(async () => {
    process.exitCode = exitCode;
    ResultCommand.optionsPath = '';
    sinon.restore();
    await Setup.removeSuiteTmp(suite);
  });

  it('returns the runInternal result', async () => {
    expect(await new ResultCommand([], config()).run()).to.deep.equal({ value: 42 });
  });

  it('returns optionsFileCreated when a default options file was written', async () => {
    ResultCommand.optionsPath = Setup.suiteTmp(suite, 'options.json');
    expect(await new ResultCommand([], config()).run()).to.deep.equal({ optionsFileCreated: ResultCommand.optionsPath });
  });

  it('returns undefined after a handled error', async () => {
    sinon.stub(CommandBase.prototype, 'warn');
    expect(await new FailingCommand(new Error('boom')).run()).to.be.undefined;
    expect(process.exitCode).to.equal(1);
  });
});

describe('ConditionalError Tests', () => {
  it('Can handle nulls', () => {
    const error = new ConditionalError(null as unknown as string, null as unknown as boolean);
    expect(error).to.be.instanceOf(ConditionalError);
  });
  it('Can create instance', () => {
    const error = new ConditionalError('test error', true);
    expect(error).to.be.instanceOf(ConditionalError);
    expect(error.message).equals('test error');
    expect(error.isRethrown).equals(true);
  });
});

describe('CommandBase', () => {
  const $$ = new MockTestContext();
  let command: TestCommand = null as unknown as TestCommand;

  beforeEach('Create Command', async () => {
    const mockOrg = new MockOrg($$);
    command = new TestCommand([], new Config(null as unknown as ConstructorParameters<typeof Config>[0]));
    command.org = await mockOrg.init();
  });

  it('Can create instance', () => {
    expect(command).to.be.instanceOf(TestCommand);
    expect(command.testConnection).to.exist;
    expect(command.testOrg).to.exist;
    expect(command.testOrgAlias).to.exist;
    expect(command.testOrgId).to.exist;
    expect(command.testUX).to.exist;
  });

  it('Can raiseError Handle Nulls', () => {
    const error: ConditionalError = command.testRaiseError();
    expect(error).to.be.instanceOf(ConditionalError);
    expect(error.message).equals('');
    expect(error.isRethrown).equals(false);
  });

  it('Can raiseError', () => {
    const error: ConditionalError = command.testRaiseError('test error');
    expect(error).to.be.instanceOf(ConditionalError);
    expect(error.message).equals('test error');
    expect(error.isRethrown).equals(false);
  });

  it('Can errorHandler Handle Nulls', () => {
    try {
      command.testErrorHandler(null as unknown as Error, false);
    } catch {
      expect.fail();
    }
  });

  it('Can errorHandler Handle Error ', () => {
    try {
      const err = new Error('error');
      command.testErrorHandler(err, false);
    } catch {
      expect.fail();
    }
  });

  it('Can errorHandler Handle and Rethrow Error ', () => {
    const err = new Error('error');
    expect(() => command.testErrorHandler(err, true)).to.throw(Error, 'error').that.equals(err);
  });
  it('Can errorHandler Handle ConditionalError ', () => {
    try {
      const err = new ConditionalError('error');
      command.testErrorHandler(err, false);
    } catch {
      expect.fail();
    }
  });

  it('Can errorHandler Handle and Rethrow ConditionalError ', () => {
    // A ConditionalError is only re-thrown when it is flagged as re-thrown
    const err = new ConditionalError('error', true);
    expect(() => command.testErrorHandler(err, true)).to.throw(ConditionalError, 'error').that.equals(err);
  });

  it('Can errorHandler Handle and Not Rethrow non-rethrown ConditionalError ', () => {
    const err = new ConditionalError('error');
    expect(() => command.testErrorHandler(err, true)).to.not.throw();
  });
  it('Can errorHandler Handle TestError ', () => {
    try {
      const err = new TestError('error');
      command.testErrorHandler(err, false);
    } catch {
      expect.fail();
    }
  });

  it('Can errorHandler Handle and Rethrow TestError ', () => {
    const err = new TestError('error');
    expect(() => command.testErrorHandler(err, true)).to.throw(TestError, 'error').that.equals(err);
  });

  it('Can run', async () => {
    const exitCode = process.exitCode;
    try {
      await command.run();
      expect(process.exitCode).to.equal(0);
    } finally {
      process.exitCode = exitCode;
    }
  });
});

describe('CommandBase failures', () => {
  const $$ = new MockTestContext();
  let savedExitCode: typeof process.exitCode;

  beforeEach(() => {
    savedExitCode = process.exitCode;
    process.exitCode = undefined;
  });

  afterEach(() => {
    process.exitCode = savedExitCode;
  });

  it('warns, logs Done and sets exitCode 1 without --json', async () => {
    const command = new FailingCommand(new Error('it broke'));
    const warn = $$.SANDBOX.stub(command, 'warn');
    const log = $$.SANDBOX.stub(command, 'log');
    await command.run();
    expect(warn.args.map((a) => a[0])).to.deep.equal(['it broke']);
    expect(log.args.map((a) => a[0])).to.include('Done.');
    expect(process.exitCode).to.equal(1);
  });

  it('reports a failure as an SfError with exit code 1 with --json', async () => {
    const original = new Error('it broke');
    const command = new FailingCommand(original, ['--json']);
    expect(command.jsonEnabled()).to.be.true;
    let error: SfError | undefined;
    try {
      await command.run();
    } catch (err) {
      error = err as SfError;
    }
    expect(error).to.be.instanceOf(SfError);
    expect(error!.message).to.equal('it broke');
    expect(error!.exitCode).to.equal(1);
    expect(error!.cause).to.equal(original);
    expect(process.exitCode).to.equal(1);
  });

  it('keeps the error name and handles ConditionalErrors and non-errors with --json', async () => {
    let error: SfError | undefined;
    try {
      await new FailingCommand(new TestError('custom'), ['--json']).run();
    } catch (err) {
      error = err as SfError;
    }
    expect(error!.name).to.equal('CommandError');

    try {
      await new FailingCommand(new ConditionalError('conditional'), ['--json']).run();
    } catch (err) {
      error = err as SfError;
    }
    expect(error!.message).to.equal('conditional');
    expect(error!.exitCode).to.equal(1);

    try {
      await new FailingCommand('plain', ['--json']).run();
    } catch (err) {
      error = err as SfError;
    }
    expect(error!.message).to.equal('Error: "plain"');
    expect(error!.exitCode).to.equal(1);
  });

  it('does not throw on success with --json', async () => {
    const command = new TestCommand(['--json'], new Config(null as unknown as ConstructorParameters<typeof Config>[0]));
    await command.run();
    expect(process.exitCode).to.equal(0);
  });
});

describe('readIdsFromFlagOrFile Tests', function () {
  const ID = '068r0000003slVtAAI';
  const idsTxtPath = Setup.suiteTmp('command-base', 'ids.txt');
  const idsCsvPath = Setup.suiteTmp('command-base', 'ids.csv');

  const ids = `${ID}, ${ID}, ${ID} , ${ID} ,,,${ID}`;

  async function cleanUp(): Promise<boolean> {
    try {
      await Setup.removeSuiteTmp('command-base');
      return true;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.log(err);
      return false;
    }
  }

  beforeEach(async () => {
    await cleanUp();
    await Utils.mkDirPath(Setup.suiteTmp('command-base'));
    await Utils.copyFile(path.join(Setup.testFilesPath, 'ids.save.txt'), idsTxtPath);
    await Utils.copyFile(path.join(Setup.testFilesPath, 'ids.save.csv'), idsCsvPath);
  });

  afterEach(async () => {
    await cleanUp();
  });


  it('Can Read TXT', async () => {
    const result = await CommandBase.readIdsFromFlagOrFile(idsTxtPath);
    validate(result);
  });

  it('Can Read CSV', async () => {
    const result = await CommandBase.readIdsFromFlagOrFile(idsCsvPath);
    validate(result);
  });

  it('Can Parse String', async () => {
    const result = await CommandBase.readIdsFromFlagOrFile(ids);
    validate(result);
  });

  function validate(results: string[]) {
    expect(results).to.not.be.empty;
    let id;
    for(const result of results) {
      if(!id) {
        id = result;
      } else {
        expect(result).to.equal(id);
      }
    }
    expect(id).to.equal(ID);
  }
});
