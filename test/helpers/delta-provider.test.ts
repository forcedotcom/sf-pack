import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import sinon from 'sinon';
import { DeltaOptions } from '../../src/helpers/delta-options.js';
import { DeltaCommandBase } from '../../src/helpers/delta-command.js';
import { Delta, DeltaProvider } from '../../src/helpers/delta-provider.js';
import Utils from '../../src/helpers/utils.js';
import Setup from './setup.js';

const config = new DeltaOptions({
  source: 'source',
  destination: 'destination',
  forceFile: 'force',
  ignoreFile: 'ignore',
});

export class TestDeltaProvider extends DeltaProvider {
  public name = 'TestDeltaProvider';
  public deltaLineToken = '\n';
  public deltas = new Map<string, any>();

  public processDeltaLine(deltaLine: string): void {
    if (!deltaLine) {
      return;
    }

    // const parts: string[] = deltaLine.split(this.deltaLineToken);
    // this.deltas.set(parts[1], parts[0]);
  }

  public getMessage(name: string): string {
    return name;
  }

  public async *diff(source: string): AsyncGenerator<Delta, any, any> {
    if (!source) {
      return null;
    }
    // returning a non-existant file - just testing the provider code works - we have no delta
    yield await Promise.resolve(new Delta(DeltaProvider.deltaTypeKind.A, 'bogus.txt'));
  }
}

describe('Delta Tests', () => {
  it('Can Handle Nulls', async () => {
    const results = new Delta(null as unknown as string, null as unknown as string);

    expect(results.deltaFile).to.be.null;
    expect(results.deltaKind).to.be.null;
  });
});
describe('DeltaProvider Tests', () => {
  describe('fullCopyDirNames Tests', () => {
    it('Can Handle Nulls', async () => {
      const deltaOptions = await DeltaCommandBase.getDeltaOptions(config);
      deltaOptions.fullCopyDirNames = null as unknown as string[];
      expect(DeltaProvider.getFullCopyPath(null as unknown as string, null as unknown as string[])).is.null;
      expect(DeltaProvider.getFullCopyPath('', null as unknown as string[])).is.null;
      expect(DeltaProvider.getFullCopyPath(null as unknown as string, deltaOptions.fullCopyDirNames)).is.null;
    });

    it('Can Identify Full Copy Dir Names', async () => {
      const deltaOptions = await DeltaCommandBase.getDeltaOptions(config);
      const fullCopyDirName = deltaOptions.fullCopyDirNames[0];
      const fileName = 'something.site-meta.xml';

      let result = DeltaProvider.getFullCopyPath(
        `anything${path.sep}${fullCopyDirName}${path.sep}${fileName}`,
        deltaOptions.fullCopyDirNames
      );
      expect(`anything${path.sep}${fullCopyDirName}${path.sep}something${path.sep}`).equals(result);

      result = DeltaProvider.getFullCopyPath(
        `anything${path.sep}foldername${path.sep}${fileName}`,
        deltaOptions.fullCopyDirNames
      );
      expect(result).is.null;

      result = DeltaProvider.getFullCopyPath(
        `anything${path.sep}${fullCopyDirName}${path.sep}something.txt`,
        deltaOptions.fullCopyDirNames
      );
      expect(result).is.null;

      result = DeltaProvider.getFullCopyPath(
        `anything${path.sep}${fullCopyDirName}${path.sep}something.txt`,
        deltaOptions.fullCopyDirNames,
        true
      );
      expect(`anything${path.sep}${fullCopyDirName}${path.sep}something.txt${path.sep}`).equals(result);
    });

    it('Can Get Full Copy Path', async () => {
      const deltaOptions = await DeltaCommandBase.getDeltaOptions(config);
      const fileName = 'something.site-meta.xml';
      const partsPath = `anything${path.sep}${deltaOptions.fullCopyDirNames[0]}${path.sep}parent${path.sep}${fileName}`;
      const result = DeltaProvider.getFullCopyPath(partsPath, deltaOptions.fullCopyDirNames);
      expect(`anything${path.sep}${deltaOptions.fullCopyDirNames[0]}${path.sep}parent${path.sep}`).equals(result);

      const parts = ['anything', 'foldername', fileName];
      const notFullCopyPath = DeltaProvider.getFullCopyPath(parts.join(path.sep), deltaOptions.fullCopyDirNames);
      expect(notFullCopyPath).is.null;
    });
  });
  describe('DeltaProvider Instance Tests', () => {
    let testItemCount = 0;
    let testFilePath: string;

    beforeEach(async () => {
      testItemCount = 0;
      const folders = new Set();
      for await (const testFile of Setup.createTestFiles(Setup.sourceRoot)) {
        // Do test specific stuff here?
        testItemCount++;
        if (!testFilePath) {
          testFilePath = testFile;
        }
        const dir = path.dirname(testFile);
        if (!folders.has(dir)) {
          folders.add(dir);
        }
      }
    });
    it('Can Create Instance', async () => {
      const results = new TestDeltaProvider();
      expect(results.name).equals('TestDeltaProvider');
    });

    it('Can Not Handle No Options', async () => {
      const provider = new TestDeltaProvider();
      try {
        await provider.run(null as unknown as DeltaOptions);
        expect.fail();
      } catch (err) {
        expect((err as Error).message).equals('No DeltaOptions specified.');
      }
    });

    it('Can Handle No Source', async () => {
      const provider = new TestDeltaProvider();
      const deltaOptions = new DeltaOptions();
      let message = '';
      try {
        await provider.run(deltaOptions);
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).to.equal('Invalid Command Options: No delta -s(ource) specified.');
    });

    it('Can Handle No Destination', async () => {
      const provider = new TestDeltaProvider();
      const deltaOptions = new DeltaOptions();
      deltaOptions.source = Setup.sourceRoot;

      const results = await provider.run(deltaOptions);
      expect(results.Copy).equals(0);
    });

    it('Can run', async () => {
      const provider = new TestDeltaProvider();
      const deltaOptions = new DeltaOptions();
      deltaOptions.source = Setup.sourceRoot;
      deltaOptions.destination = Setup.destinationRoot;
      deltaOptions.deleteReportFile = Setup.deleteReportFile;
      deltaOptions.forceFile = Setup.deltaIgnoreFile;
      deltaOptions.ignoreFile = Setup.deltaIgnoreFile;

      const results = await provider.run(deltaOptions);
      expect(results.Copy).equals(0);
      expect(results.Copy).lessThanOrEqual(testItemCount);
    });
  });
});

describe('DeltaProvider.isSiblingName Tests', () => {
  it('matches the file itself and its -meta.xml', () => {
    expect(DeltaProvider.isSiblingName('Foo.cls', 'Foo.cls')).to.be.true;
    expect(DeltaProvider.isSiblingName('Foo.cls-meta.xml', 'Foo.cls')).to.be.true;
  });
  it('does not match files with a different base name', () => {
    expect(DeltaProvider.isSiblingName('Foo.Bar.cls', 'Foo.cls')).to.be.false;
    expect(DeltaProvider.isSiblingName('FooBar.cls', 'Foo.cls')).to.be.false;
  });
  it('a dotfile only matches itself', () => {
    expect(DeltaProvider.isSiblingName('.gitignore', '.gitignore')).to.be.true;
    expect(DeltaProvider.isSiblingName('.gitignore-meta.xml', '.gitignore')).to.be.false;
    expect(DeltaProvider.isSiblingName('other.txt', '.gitignore')).to.be.false;
  });
});

describe('DeltaProvider.readEntries Tests', () => {
  const suite = 'delta-provider-entries';
  beforeEach(async () => {
    await Setup.makeSuiteTmp(suite);
  });
  afterEach(async () => {
    await Setup.removeSuiteTmp(suite);
  });
  it('skips blank lines, trims entries and normalizes paths', async () => {
    const file = Setup.suiteTmp(suite, 'entries.txt');
    const lines = ['  a/b/Foo.cls  ', '', '   ', 'c\\d\\Bar.cls', '\te/Baz.cls\t', ''];
    await fs.writeFile(file, lines.join('\n'));
    const entries: string[] = [];
    for await (const entry of new TestDeltaProvider().readEntries(file)) {
      entries.push(entry);
    }
    expect(entries).to.deep.equal(['a/b/Foo.cls', 'c\\d\\Bar.cls', 'e/Baz.cls'].map((e) => Utils.normalizePath(e)));
  });
});

class FixedDeltaProvider extends TestDeltaProvider {
  public constructor(private readonly fixed: Delta[]) {
    super();
  }
  public async *diff(): AsyncGenerator<Delta, any, any> {
    for (const delta of this.fixed) {
      yield await Promise.resolve(delta);
    }
  }
}

describe('DeltaProvider.diffWithForce Tests', () => {
  const kind = DeltaProvider.deltaTypeKind;
  const source = path.join('proj', 'force-app');
  const inside = path.join(source, 'Foo.cls');
  const run = async (fixed: Delta[], forced: string[]): Promise<Array<[string, string]>> => {
    const results: Array<[string, string]> = [];
    for await (const delta of new FixedDeltaProvider(fixed).diffWithForce(source, new Set(forced))) {
      results.push([delta.deltaKind, delta.deltaFile]);
    }
    return results;
  };
  it('reports a forced modified file as added', async () => {
    expect(await run([new Delta(kind.M, inside)], [inside])).to.deep.equal([[kind.A, inside]]);
  });
  it('reports a forced unchanged file as added', async () => {
    expect(await run([new Delta(kind.NONE, inside)], [inside])).to.deep.equal([[kind.A, inside]]);
  });
  it('adds a forced file under the source that was never reported', async () => {
    expect(await run([], [inside])).to.deep.equal([[kind.A, inside]]);
  });
  it('does not add a forced file outside the source', async () => {
    expect(await run([], [path.join('proj', 'force-app2', 'x.cls')])).to.deep.equal([]);
  });
  // SKIPPED: src bug - a forced file reported as D is yielded as D and then again as A by the trailing loop
  // in diffWithForce (it is never added to 'seen'), so it is both deleted and added.
  it('keeps a forced deleted file as deleted', async () => {
    expect(await run([new Delta(kind.D, inside)], [inside])).to.deep.equal([[kind.D, inside]]);
  });
  it('passes through deltas that are not forced', async () => {
    const other = path.join(source, 'Other.cls');
    expect(await run([new Delta(kind.M, other)], [])).to.deep.equal([[kind.M, other]]);
  });
});

describe('DeltaProvider.logMessage console Tests', () => {
  afterEach(() => {
    sinon.restore();
  });
  it('writes console messages to the console', async () => {
    const log = sinon.stub(console, 'log');
    await new TestDeltaProvider().logMessage('shown', true);
    expect(log.calledOnceWith('shown')).to.be.true;
  });
  it('writes nothing to the console when isConsoleQuiet is set', async () => {
    const log = sinon.stub(console, 'log');
    const provider = new TestDeltaProvider();
    provider.isConsoleQuiet = true;
    provider.deltaOptions.logAllMessagesToConsole = true;
    await provider.logMessage('hidden', true);
    expect(log.called).to.be.false;
  });
});
