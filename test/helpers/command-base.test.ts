import path from 'node:path';
import { expect } from 'chai';
import { Config } from '@oclif/core';
import { Org, Connection } from '@salesforce/core';
import { Ux } from '@salesforce/sf-plugins-core';
import { ConditionalError, CommandBase } from '../../src/helpers/command-base.js';
import Utils from '../../src/helpers/utils.js';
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

describe('ConditionalError Tests', () => {
  it('Can handle nulls', () => {
    const error = new ConditionalError(null as unknown as string, null as unknown as boolean);
    expect(error).to.not.be.null;
  });
  it('Can create instance', () => {
    const error = new ConditionalError('test error', true);
    expect(error).to.not.be.null;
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
    expect(command).to.not.be.null;
    expect(command.testConnection).to.not.be.null;
    expect(command.testOrg).to.not.be.null;
    expect(command.testOrgAlias).to.not.be.null;
    expect(command.testOrgId).to.not.be.null;
    expect(command.testUX).to.not.be.null;
  });

  it('Can raiseError Handle Nulls', () => {
    const error: ConditionalError = command.testRaiseError();
    expect(error).to.not.be.null;
    expect(error.message).equals('');
    expect(error.isRethrown).equals(false);
  });

  it('Can raiseError', () => {
    const error: ConditionalError = command.testRaiseError('test error');
    expect(error).to.not.be.null;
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

describe('readIdsFromFlagOrFile Tests', function () {
  const ID = '068r0000003slVtAAI';
  const idsTxtPath = path.join(Setup.testFilesPath ,'ids.txt');
  const idsCsvPath = path.join(Setup.testFilesPath ,'ids.csv');

  const ids = `${ID}, ${ID}, ${ID} , ${ID} ,,,${ID}`;

  async function cleanUp(): Promise<boolean> {
    try {
      await Utils.deleteFile(idsTxtPath);
      await Utils.deleteFile(idsCsvPath);
      return true;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.log(err);
      return false;
    }
  }

  beforeEach(async () => {
    await cleanUp();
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
