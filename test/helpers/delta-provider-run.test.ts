import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import md5File from 'md5-file';
import sinon from 'sinon';
import { DeltaOptions } from '../../src/helpers/delta-options.js';
import { Delta, DeltaProvider } from '../../src/helpers/delta-provider.js';
import Git from '../../src/commands/source/delta/git.js';
import Md5 from '../../src/commands/source/delta/md5.js';
import Utils from '../../src/helpers/utils.js';
import Constants from '../../src/helpers/constants.js';
import Setup from './setup.js';

const root = Setup.getTmpPath('delta-gaps-provider');
const src = path.join(root, 'src');
const dest = path.join(root, 'dest');
const gitFile = path.join(root, 'git.txt');
const md5Path = path.join(root, 'hashes', 'md5.txt');
const ignorePath = path.join(root, 'ignore.txt');
const forcePath = path.join(root, 'force.txt');
const reportPath = path.join(root, 'deleted.txt');

const write = async (relPath: string, content = 'x'): Promise<string> => {
  const p = path.join(src, relPath);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, content);
  return p;
};
const exists = (p: string): Promise<boolean> => Utils.pathExists(p);
const gitLines = async (...lines: string[][]): Promise<void> => {
  await fs.writeFile(gitFile, lines.map((l) => l.join('\t')).join(Constants.EOL) + Constants.EOL);
};
const opts = (extra: Partial<DeltaOptions> = {}, deltaFilePath = gitFile): DeltaOptions =>
  new DeltaOptions({ source: src, destination: dest, deltaFilePath, ...extra });
const listDest = async (): Promise<string[]> => {
  const out: string[] = [];
  for await (const f of Utils.getFiles(dest)) {
    out.push(path.relative(dest, f));
  }
  return out.sort();
};
const sorted = (...paths: string[]): string[] => paths.sort();

describe('DeltaProvider run behavior', () => {
  beforeEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.mkdir(src, { recursive: true });
    await fs.mkdir(dest, { recursive: true });
  });
  afterEach(async () => {
    sinon.restore();
    await fs.rm(root, { recursive: true, force: true });
  });

  describe('getMetadataPair', () => {
    it('returns null for empty or unpaired paths', () => {
      expect(DeltaProvider.getMetadataPair('')).to.be.null;
      expect(DeltaProvider.getMetadataPair(null as unknown as string)).to.be.null;
      expect(DeltaProvider.getMetadataPair('a/b/readme.txt')).to.be.null;
      expect(DeltaProvider.getMetadataPair('a/b/Foo.object-meta.xml')).to.be.null;
    });
    it('pairs a content file with its -meta.xml and vice versa', () => {
      const cls = Utils.normalizePath('a/classes/Foo.cls');
      expect(DeltaProvider.getMetadataPair('a/classes/Foo.cls')).to.deep.equal([cls, `${cls}-meta.xml`]);
      expect(DeltaProvider.getMetadataPair('a/classes/Foo.cls-meta.xml')).to.deep.equal([cls, `${cls}-meta.xml`]);
      const wdash = Utils.normalizePath('a/wave/Dash.wdash');
      expect(DeltaProvider.getMetadataPair('a/wave/Dash.wdash')).to.deep.equal([wdash, `${wdash}-meta.xml`]);
    });
  });

  describe('run', () => {
    it('throws when no options are given', async () => {
      let message = '';
      try {
        await new Git.gitDeltaProvider().run(null as unknown as DeltaOptions);
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).to.equal('No DeltaOptions specified.');
    });

    it('returns empty metrics and copies nothing when options are invalid', async () => {
      await gitLines(['M', 'a.txt']);
      const log = sinon.stub(console, 'log');
      const metrics = await new Git.gitDeltaProvider().run(opts({ source: null as unknown as string }));
      expect(log.args.flat().join('\n')).to.contain('Invalid Command Options: No delta -s(ource) specified.');
      expect(metrics).to.deep.equal({ Copy: 0, Del: 0, None: 0, Ign: 0 });
      expect(await listDest()).to.deep.equal([]);
    });

    it('does nothing without a destination', async () => {
      const cls = await write('classes/Foo.cls');
      await gitLines(['M', cls]);
      const provider = new Git.gitDeltaProvider();
      provider.logFilePath = path.join(root, 'nodest.log');
      const metrics = await provider.run(opts({ destination: null as unknown as string }));
      expect(metrics).to.deep.equal({ Copy: 0, Del: 0, None: 0, Ign: 0 });
      expect(await listDest()).to.deep.equal([]);
      expect(await fs.readFile(provider.logFilePath, 'utf8')).to.contain('No destination defined - nothing to do.');
    });

    it('copies the -meta.xml pair when the content file changes, and not unrelated files', async () => {
      const cls = await write('classes/Foo.cls');
      await write('classes/Foo.cls-meta.xml');
      await write('classes/Bar.cls');
      await write('classes/Bar.cls-meta.xml');
      await gitLines(['M', cls]);
      const metrics = await new Git.gitDeltaProvider().run(opts());
      expect(metrics.Copy).to.equal(2);
      expect(await listDest()).to.deep.equal(
        sorted(path.join('classes', 'Foo.cls'), path.join('classes', 'Foo.cls-meta.xml'))
      );
    });

    it('copies the content file when only the -meta.xml changed', async () => {
      await write('triggers/T.trigger');
      const meta = await write('triggers/T.trigger-meta.xml');
      await gitLines(['A', meta]);
      const metrics = await new Git.gitDeltaProvider().run(opts());
      expect(metrics.Copy).to.equal(2);
      expect(await listDest()).to.deep.equal(
        sorted(path.join('triggers', 'T.trigger'), path.join('triggers', 'T.trigger-meta.xml'))
      );
    });

    it('does not copy an ignored pair file but still copies the changed file', async () => {
      const cls = await write('classes/Foo.cls');
      const meta = await write('classes/Foo.cls-meta.xml');
      await fs.writeFile(ignorePath, meta + Constants.EOL);
      await gitLines(['M', cls]);
      const metrics = await new Git.gitDeltaProvider().run(opts({ ignoreFile: ignorePath }));
      expect(await listDest()).to.deep.equal([path.join('classes', 'Foo.cls')]);
      expect(metrics.Copy).to.equal(1);
      expect(metrics.Ign).to.be.greaterThan(0);
    });

    it('ignores a delta whose file is in the ignore set', async () => {
      const cls = await write('classes/Foo.cls');
      await fs.writeFile(ignorePath, cls + Constants.EOL);
      await gitLines(['M', cls]);
      const metrics = await new Git.gitDeltaProvider().run(opts({ ignoreFile: ignorePath }));
      expect(metrics).to.deep.equal({ Copy: 0, Del: 0, None: 0, Ign: 1 });
      expect(await listDest()).to.deep.equal([]);
    });

    it('includes the bot anchor file when a botVersion changes', async () => {
      const ver = await write('bots/MyBot/v1.botVersion-meta.xml');
      await write('bots/MyBot/MyBot.bot-meta.xml');
      await gitLines(['M', ver]);
      const metrics = await new Git.gitDeltaProvider().run(opts());
      const copied = await listDest();
      expect(copied).to.include(path.join('bots', 'MyBot', 'MyBot.bot-meta.xml'));
      expect(copied).to.include(path.join('bots', 'MyBot', 'v1.botVersion-meta.xml'));
      expect(metrics.Copy).to.be.greaterThan(1);
    });

    it('skips an ignored bot anchor', async () => {
      const ver = await write('bots/MyBot/v1.botVersion-meta.xml');
      const anchor = await write('bots/MyBot/MyBot.bot-meta.xml');
      await fs.writeFile(ignorePath, anchor + Constants.EOL);
      await gitLines(['M', ver]);
      const metrics = await new Git.gitDeltaProvider().run(opts({ ignoreFile: ignorePath }));
      expect(await listDest()).to.not.include(path.join('bots', 'MyBot', 'MyBot.bot-meta.xml'));
      expect(metrics.Ign).to.be.greaterThan(0);
    });

    it('does not write files on a dry run but still counts them', async () => {
      const cls = await write('classes/Foo.cls');
      await write('classes/Foo.cls-meta.xml');
      await gitLines(['M', cls]);
      const metrics = await new Git.gitDeltaProvider().run(opts({ isDryRun: true }));
      expect(metrics.Copy).to.equal(2);
      expect(await listDest()).to.deep.equal([]);
    });

    it('copies a whole full-copy folder once for several deltas, plus the parent -meta.xml', async () => {
      const js = await write('lwc/comp/comp.js');
      const html = await write('lwc/comp/comp.html');
      await write('lwc/comp/__tests__/comp.test.js');
      await write('lwc/other/other.js');
      const exp = await write('experiences/site/config/a.json');
      await write('experiences/site.site-meta.xml');
      await gitLines(['M', js], ['M', html], ['A', exp]);
      const metrics = await new Git.gitDeltaProvider().run(opts());
      expect(await listDest()).to.deep.equal(
        sorted(
          path.join('experiences', 'site', 'config', 'a.json'),
          path.join('experiences', 'site.site-meta.xml'),
          path.join('lwc', 'comp', '__tests__', 'comp.test.js'),
          path.join('lwc', 'comp', 'comp.html'),
          path.join('lwc', 'comp', 'comp.js')
        )
      );
      expect(metrics.Copy).to.equal(5);
    });

    it('skips a parent meta file that is ignored', async () => {
      const exp = await write('experiences/site/config/a.json');
      const parentMeta = await write('experiences/site.site-meta.xml');
      await fs.writeFile(ignorePath, parentMeta + Constants.EOL);
      await gitLines(['A', exp]);
      const metrics = await new Git.gitDeltaProvider().run(opts({ ignoreFile: ignorePath }));
      expect(await listDest()).to.deep.equal([path.join('experiences', 'site', 'config', 'a.json')]);
      expect(metrics.Ign).to.equal(1);
    });

    it('logs a warning and counts nothing for an unknown delta kind', async () => {
      const cls = await write('classes/Foo.cls');
      await gitLines(['X', cls]);
      const provider = new Git.gitDeltaProvider();
      provider.logFilePath = path.join(root, 'run.log');
      const metrics = await provider.run(opts());
      expect(metrics).to.deep.equal({ Copy: 0, Del: 0, None: 0, Ign: 0 });
      expect(await fs.readFile(provider.logFilePath, 'utf8')).to.contain(
        `WARNING: Unknown Delta (X): ${Utils.normalizePath(cls)}`
      );
    });

    it('rethrows an error thrown while diffing', async () => {
      class Boom extends DeltaProvider {
        public name = 'boom';
        public deltaLineToken = '\t';
        public deltas = new Map<string, any>();
        public processDeltaLine(): void {}
        public getMessage(n: string): string {
          return n;
        }
        // eslint-disable-next-line require-yield
        public async *diff(): AsyncGenerator<Delta, any, any> {
          throw new Error('kaboom');
        }
      }
      const provider = new Boom();
      provider.logFilePath = path.join(root, 'boom.log');
      const log = sinon.stub(console, 'log');
      let error: Error | undefined;
      try {
        await provider.run(opts());
      } catch (err) {
        error = err as Error;
      } finally {
        log.restore();
      }
      expect(error?.message).to.equal('kaboom');
    });
  });

  describe('md5 deltas', () => {
    const hashOf = (p: string): string => md5File.sync(p);

    it('classifies added, modified, unchanged and deleted files and rewrites the hash file', async () => {
      const same = await write('a/same.txt', 'same');
      const mod = await write('a/mod.txt', 'new content');
      const added = await write('a/added.txt', 'added');
      const gone = path.join(src, 'a', 'gone.txt');
      await fs.mkdir(path.dirname(md5Path), { recursive: true });
      await fs.writeFile(
        md5Path,
        [
          `${Utils.normalizePath(same)}=${hashOf(same)}`,
          `${Utils.normalizePath(mod)}=stale-hash`,
          `${Utils.normalizePath(gone)}=abc`,
        ].join(Constants.EOL) + Constants.EOL
      );
      const metrics = await new Md5.md5DeltaProvider().run(opts({ deleteReportFile: reportPath }, md5Path));
      expect(metrics).to.deep.equal({ Copy: 2, Del: 1, None: 1, Ign: 0 });
      expect(await listDest()).to.deep.equal(sorted(path.join('a', 'added.txt'), path.join('a', 'mod.txt')));
      expect(await fs.readFile(reportPath, 'utf8')).to.equal(Utils.normalizePath(gone) + Constants.EOL);

      const lines = (await fs.readFile(md5Path, 'utf8')).split(Constants.EOL).filter((l) => l);
      expect(lines.sort()).to.deep.equal(
        [
          `${Utils.normalizePath(same)}=${hashOf(same)}`,
          `${Utils.normalizePath(mod)}=${hashOf(mod)}`,
          `${Utils.normalizePath(added)}=${hashOf(added)}`,
        ].sort()
      );
    });

    it('creates the hash file (and its folder) when it does not exist', async () => {
      const f = await write('a/one.txt', '1');
      expect(await exists(path.dirname(md5Path))).to.be.false;
      await new Md5.md5DeltaProvider().run(opts({}, md5Path));
      expect(await fs.readFile(md5Path, 'utf8')).to.equal(`${Utils.normalizePath(f)}=${hashOf(f)}${Constants.EOL}`);
    });

    it('does not rewrite the hash file when nothing changed', async () => {
      const f = await write('a/one.txt', '1');
      await fs.mkdir(path.dirname(md5Path), { recursive: true });
      const original = `${Utils.normalizePath(f)}=${hashOf(f)}${Constants.EOL}`;
      await fs.writeFile(md5Path, original);
      const before = (await fs.stat(md5Path)).mtimeMs;
      const metrics = await new Md5.md5DeltaProvider().run(opts({}, md5Path));
      expect(metrics).to.deep.equal({ Copy: 0, Del: 0, None: 1, Ign: 0 });
      expect(await fs.readFile(md5Path, 'utf8')).to.equal(original);
      expect((await fs.stat(md5Path)).mtimeMs).to.equal(before);
    });

    it('recopies a file named in the force file even when unchanged, and removes a stale delete report', async () => {
      const f = await write('a/one.txt', '1');
      await fs.mkdir(path.dirname(md5Path), { recursive: true });
      await fs.writeFile(md5Path, `${Utils.normalizePath(f)}=${hashOf(f)}${Constants.EOL}`);
      await fs.writeFile(forcePath, f + Constants.EOL);
      await fs.writeFile(reportPath, 'stale' + Constants.EOL);
      const metrics = await new Md5.md5DeltaProvider().run(
        opts({ forceFile: forcePath, deleteReportFile: reportPath }, md5Path)
      );
      expect(metrics.Copy).to.equal(1);
      expect(await listDest()).to.deep.equal([path.join('a', 'one.txt')]);
      expect(await exists(reportPath)).to.be.false;
    });

    it('uses the configured source when diff() is called without one', async () => {
      const f = await write('a/one.txt', '1');
      const provider = new Md5.md5DeltaProvider();
      provider.deltaOptions = opts({}, md5Path);
      const seen: Delta[] = [];
      for await (const d of provider.diff(undefined as unknown as string)) {
        seen.push(d);
      }
      expect(seen).to.have.length(1);
      expect(seen[0].deltaFile).to.equal(Utils.normalizePath(f));
      expect(seen[0].deltaKind).to.equal('A');
    });
  });

  describe('git deltas', () => {
    it('diff skips deltas outside the source path and uses deltaOptions.source by default', async () => {
      const inside = await write('classes/Foo.cls');
      const outside = path.join(root, 'elsewhere', 'Bar.cls');
      const provider = new Git.gitDeltaProvider();
      provider.deltaOptions = opts();
      provider.processDeltaLine(`M\t${inside}`);
      provider.processDeltaLine(`D\t${outside}`);
      const seen: Delta[] = [];
      for await (const d of provider.diff()) {
        seen.push(d);
      }
      expect(seen.map((d) => [d.deltaKind, d.deltaFile])).to.deep.equal([['M', Utils.normalizePath(inside)]]);
    });

    it('writes a delete report for D lines and counts them', async () => {
      const gone = path.join(src, 'classes', 'Gone.cls');
      await gitLines(['D', gone]);
      const metrics = await new Git.gitDeltaProvider().run(opts({ deleteReportFile: reportPath }));
      expect(metrics).to.deep.equal({ Copy: 0, Del: 1, None: 0, Ign: 0 });
      expect(await fs.readFile(reportPath, 'utf8')).to.equal(Utils.normalizePath(gone) + Constants.EOL);
    });

    it('getMessage returns the localized message', () => {
      expect(new Git.gitDeltaProvider().getMessage('source.delta.git.gitFlagDescription'))
        .to.be.a('string')
        .and.not.equal('');
      expect(new Md5.md5DeltaProvider().getMessage('source.delta.md5.md5FlagDescription'))
        .to.be.a('string')
        .and.not.equal('');
    });
  });

  describe('loadDeltaFile and logging', () => {
    it('skips blank and invalid lines', async () => {
      await fs.writeFile(
        gitFile,
        `M\ta.txt${Constants.EOL}${Constants.EOL}   ${Constants.EOL}no-token-here${Constants.EOL}A\tb.txt${Constants.EOL}`
      );
      const provider = new Git.gitDeltaProvider();
      await provider.loadDeltaFile(gitFile);
      expect(Array.from(provider.deltas.entries())).to.deep.equal([
        [Utils.normalizePath('a.txt'), 'M'],
        [Utils.normalizePath('b.txt'), 'A'],
      ]);
    });

    it('warns about a file that has no valid lines', async () => {
      await fs.writeFile(gitFile, `nothing valid${Constants.EOL}`);
      const provider = new Git.gitDeltaProvider();
      const log = sinon.stub(console, 'log');
      await provider.loadDeltaFile(gitFile);
      expect(provider.deltas.size).to.equal(0);
      expect(log.args.flat().join('\n')).to.contain('WARNING: blank or invalid delta file');
    });

    it('loads only once', async () => {
      await gitLines(['M', 'a.txt']);
      const provider = new Git.gitDeltaProvider();
      await provider.loadDeltaFile(gitFile);
      await gitLines(['M', 'a.txt'], ['M', 'b.txt']);
      await provider.loadDeltaFile(gitFile);
      expect(provider.deltas.size).to.equal(1);
    });

    it('logMessage writes to the log file, stringifies objects, and only echoes to the console when asked', async () => {
      const provider = new Git.gitDeltaProvider();
      provider.logFilePath = path.join(root, 'x.log');
      const log = sinon.stub(console, 'log');
      await provider.logMessage('quiet');
      expect(log.called).to.be.false;
      await provider.logMessage('loud', true);
      await provider.logMessage({ a: 1 } as unknown as string);
      provider.deltaOptions.logAllMessagesToConsole = true;
      await provider.logMessage('everything');
      expect(log.args.map((a) => a[0])).to.deep.equal(['loud', 'everything']);
      expect(await fs.readFile(provider.logFilePath, 'utf8')).to.equal(
        ['quiet', 'loud', '{"a":1}', 'everything'].join(Constants.EOL) + Constants.EOL
      );
    });

    it('resets an existing log file at the start of a run', async () => {
      const provider = new Git.gitDeltaProvider();
      provider.logFilePath = path.join(root, 'run.log');
      await fs.writeFile(provider.logFilePath, 'old run\n');
      await gitLines(['M', path.join(src, 'x.txt')]);
      await provider.run(opts());
      const text = await fs.readFile(provider.logFilePath, 'utf8');
      expect(text).to.not.contain('old run');
      expect(text).to.contain('Begin Diff (git)');
    });
  });

  describe('dry run and paired files', () => {
    it('a dry run does not write the delete report', async () => {
      const gone = path.join(src, 'classes', 'Gone.cls');
      await gitLines(['D', gone]);
      const metrics = await new Git.gitDeltaProvider().run(opts({ deleteReportFile: reportPath, isDryRun: true }));
      expect(metrics.Del).to.equal(1);
      expect(await exists(reportPath)).to.be.false;
    });

    it('copies a changed file and its -meta.xml sibling exactly once', async () => {
      const cls = await write('classes/Foo.cls');
      await write('classes/Foo.cls-meta.xml');
      await write('classes/FooBar.cls');
      await gitLines(['M', cls]);
      const metrics = await new Git.gitDeltaProvider().run(opts());
      expect(await listDest()).to.deep.equal(
        sorted(path.join('classes', 'Foo.cls'), path.join('classes', 'Foo.cls-meta.xml'))
      );
      expect(metrics.Copy).to.equal(2);
    });

    it('copies both files once when both are reported as changed', async () => {
      const cls = await write('classes/Foo.cls');
      const meta = await write('classes/Foo.cls-meta.xml');
      await gitLines(['M', cls], ['M', meta]);
      const metrics = await new Git.gitDeltaProvider().run(opts());
      expect(await listDest()).to.deep.equal(
        sorted(path.join('classes', 'Foo.cls'), path.join('classes', 'Foo.cls-meta.xml'))
      );
      expect(metrics.Copy).to.equal(2);
    });
  });
});
