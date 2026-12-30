import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import sinon from 'sinon';
import Setup from '../../../helpers/setup.js';
import { MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';
import { DeltaOptions } from '../../../../src/helpers/delta-options.js';
import Utils, { IOItem } from '../../../../src/helpers/utils.js';
import Git from '../../../../src/commands/source/delta/git.js';
import Constants from '../../../../src/helpers/constants.js';

const bogusGitFilePath = 'bogus_' + Setup.gitFilePath;
let gitProvider: InstanceType<typeof Git.gitDeltaProvider>;
let testFilesCreated = 0;

describe('GitDeltaProvider Tests', function () {
  beforeEach(async () => {
    gitProvider = new Git.gitDeltaProvider();
    testFilesCreated = 0;
    for await (const testFile of Setup.createTestFiles(Setup.sourceRoot)) {
      expect(testFile).is.not.null;
      if ((await Utils.getPathKind(testFile)) === IOItem.File) {
        testFilesCreated++;
      }
    }
    expect(testFilesCreated).to.be.greaterThan(0);
    if (await Utils.pathExists(bogusGitFilePath)) {
      await fs.unlink(bogusGitFilePath);
    }
  });

  it('Has Name', function () {
    expect(gitProvider.name).equals('git');
  });

  it('Has deltaLineToken', function () {
    expect(gitProvider.deltaLineToken).equals('\t');
  });

  describe('loadDeltaFile Tests', function () {
    it('Can handle null', async function () {
      expect(gitProvider.deltas.size).equals(0);
      await gitProvider.loadDeltaFile(null as unknown as string);
      expect(gitProvider.deltas.size).equals(0);
    });
    it('Can load git diff file', async function () {
      expect(gitProvider.deltas.size).equals(0);
      await gitProvider.loadDeltaFile(Setup.gitFilePath);
      expect(gitProvider.deltas.size).not.equals(0);
    });
    it("Can't handle missing git diff file", async function () {
      expect(gitProvider.deltas.size).equals(0);
      await gitProvider.loadDeltaFile(bogusGitFilePath);
      expect(gitProvider.deltas.size).equals(0);
    });
  });

  describe('diff Tests', function () {
    it('Can NOT build missing git file', async function () {
      expect(gitProvider.deltas.size).equals(0);

      gitProvider.deltaOptions.deltaFilePath = bogusGitFilePath;
      await gitProvider.loadDeltaFile();

      const diffSet = new Set();
      for await (const diff of gitProvider.diff(Setup.sourceRoot)) {
        diffSet.add(diff);
      }
      expect(diffSet.size).equals(0);
    });
    it('Can diff', async function () {
      expect(gitProvider.deltas.size).equals(0);

      gitProvider.deltaOptions.deltaFilePath = Setup.gitFilePath;
      await gitProvider.loadDeltaFile();

      const diffSet = new Set();
      for await (const diff of gitProvider.diff(Setup.sourceRoot)) {
        diffSet.add(diff);
      }
      expect(diffSet.size).not.equals(0);
      expect(diffSet.size).equals(gitProvider.deltas.size);
    });
    it('Can run', async function () {
      const deltaOptions = new DeltaOptions();
      deltaOptions.deltaFilePath = Setup.gitFilePath;
      deltaOptions.source = Setup.sourceRoot;
      deltaOptions.destination = Setup.destinationRoot;

      const metrics = await gitProvider.run(deltaOptions);

      expect(metrics.Copy).equals(testFilesCreated);
    });
    it('Doesn`t over-copy', async function () {
      // create NoCopy files which do NOT exist in the git file
      await fs.appendFile(path.join(Setup.sourceRoot, `myfileNoCopy.1.txt`), `1${Constants.EOL}`);
      await fs.appendFile(path.join(Setup.sourceRoot, `myfile.1NoCopy.txt`), `1${Constants.EOL}`);

      const deltaOptions = new DeltaOptions();
      deltaOptions.deltaFilePath = Setup.gitFilePath;
      deltaOptions.source = Setup.sourceRoot;
      deltaOptions.destination = Setup.destinationRoot;

      const metrics = await gitProvider.run(deltaOptions);

      expect(metrics.Copy).equals(testFilesCreated);
    });
  });
  describe('validateDeltaOptions Tests', function () {
    it('Checks missing minimum required', async function () {
      const deltaOptions = new DeltaOptions();

      // NOT OK
      expect(await gitProvider.validateDeltaOptions(deltaOptions)).to.equal(
        'No delta -g(it) file specified or specified file does not exist.'
      );

      // NOT OK
      deltaOptions.deltaFilePath = Setup.gitFilePath;
      expect(await gitProvider.validateDeltaOptions(deltaOptions)).to.equal('No delta -s(ource) specified.');

      // OK
      deltaOptions.source = Setup.sourceRoot;
      expect(await gitProvider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.destination = Setup.destinationRoot;
      expect(await gitProvider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.forceFile = 'force.txt';
      expect(await gitProvider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.ignoreFile = 'ignore.txt';
      expect(await gitProvider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.deleteReportFile = 'delete.txt';
      expect(await gitProvider.validateDeltaOptions(deltaOptions)).to.be.null;
    });
  });
  describe('Full Folder Copy Tests', function () {
    beforeEach(async () => {
      if (await Utils.pathExists(Setup.destinationRoot)) {
        await fs.rm(Setup.destinationRoot, { recursive: true });
      }
      await Utils.mkDirPath(Setup.destinationRoot);
    });

    it('Copies files correctly', async function () {
      // Validate Delta File
      await gitProvider.loadDeltaFile(Setup.gitFullDirFilePath);
      expect(gitProvider.deltas.size).not.equals(0);

      const deltaOptions = new DeltaOptions();
      deltaOptions.deltaFilePath = Setup.gitFullDirFilePath;
      deltaOptions.source = Setup.sourceForceAppRoot;
      deltaOptions.destination = Setup.destinationRoot;

      let sourceFilesCount = 0;
      for await (const filePath of Utils.getFiles(Setup.sourceForceAppRoot)) {
        if (filePath) {
          sourceFilesCount++;
        }
      }
      expect(sourceFilesCount).to.be.greaterThan(0);

      await gitProvider.run(deltaOptions);

      let targetFilesCount = 0;
      for await (const filePath of Utils.getFiles(Setup.destinationRoot)) {
        if (filePath) {
          targetFilesCount++;
        }
      }

      expect(19).equals(targetFilesCount);
    });
    it('Can Dry Run', async function () {
      // Validate Delta File
      await gitProvider.loadDeltaFile(Setup.gitFullDirFilePath);
      expect(gitProvider.deltas.size).not.equals(0);

      const deltaOptions = new DeltaOptions();
      deltaOptions.deltaFilePath = Setup.gitFullDirFilePath;
      deltaOptions.source = Setup.sourceForceAppRoot;
      deltaOptions.destination = Setup.destinationRoot;
      deltaOptions.isDryRun = true;

      let sourceFilesCount = 0;
      for await (const filePath of Utils.getFiles(Setup.sourceForceAppRoot)) {
        if (filePath) {
          sourceFilesCount++;
        }
      }
      expect(sourceFilesCount).to.be.greaterThan(0);

      await gitProvider.run(deltaOptions);

      let targetFilesCount = 0;
      for await (const filePath of Utils.getFiles(Setup.destinationRoot)) {
        if (filePath) {
          targetFilesCount++;
        }
      }

      expect(0).equals(targetFilesCount);
    });
  });

  describe('command', function () {
    const $$ = new MockTestContext();
    const cmdRoot = path.join(Setup.tmpPath, 'delta-gaps-git-cmd');
    const cmdSrc = path.join(cmdRoot, 'src');
    const cmdDest = path.join(cmdRoot, 'dest');
    const cmdGit = path.join(cmdRoot, 'git.txt');

    beforeEach(async () => {
      await fs.rm(cmdRoot, { recursive: true, force: true });
      await fs.mkdir(path.join(cmdSrc, 'classes'), { recursive: true });
      await fs.writeFile(path.join(cmdSrc, 'classes', 'Foo.cls'), 'a');
      await fs.writeFile(path.join(cmdSrc, 'classes', 'Foo.cls-meta.xml'), 'b');
      await fs.writeFile(path.join(cmdSrc, 'classes', 'Bar.cls'), 'c');
      await fs.writeFile(cmdGit, `M	${path.join(cmdSrc, 'classes', 'Foo.cls')}${Constants.EOL}`);
    });
    afterEach(async () => {
      await fs.rm(cmdRoot, { recursive: true, force: true });
    });

    it('copies the files named by the git diff file to the destination', async () => {
      const { exitCode, error } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest], $$);
      expect(error).to.be.undefined;
      expect(exitCode).to.equal(0);
      expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.true;
      expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls-meta.xml'))).to.be.true;
      expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Bar.cls'))).to.be.false;
    });

    it('returns the copy metrics as the command result', async () => {
      const { result } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest], $$);
      expect(result).to.deep.equal({ Copy: 2, Del: 0, None: 0, Ign: 0 });
    });

    it('--check copies nothing to the destination (dry run)', async () => {
      const { exitCode, error } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest, '--check'], $$);
      expect(error).to.be.undefined;
      expect(exitCode).to.equal(0);
      expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.false;
      expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls-meta.xml'))).to.be.false;
    });

    it('--check copies nothing when the settings come from an options file', async () => {
      const optionsFile = path.join(cmdRoot, 'options.json');
      await fs.writeFile(
        optionsFile,
        JSON.stringify({ deltaFilePath: cmdGit, source: cmdSrc, destination: cmdDest, version: 1 })
      );
      const { exitCode, error } = await runCommand(Git, ['-o', optionsFile, '-c'], $$);
      expect(error).to.be.undefined;
      expect(exitCode).to.equal(0);
      expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.false;
    });

    it('takes its settings (including the git file) from an options file', async () => {
      const optionsFile = path.join(cmdRoot, 'options.json');
      await fs.writeFile(
        optionsFile,
        JSON.stringify({ deltaFilePath: cmdGit, source: cmdSrc, destination: cmdDest, version: 1 })
      );
      const { exitCode, error } = await runCommand(Git, ['-o', optionsFile], $$);
      expect(error).to.be.undefined;
      expect(exitCode).to.equal(0);
      expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.true;
    });

    it('copies nothing when the git file does not exist', async () => {
      const { exitCode, error, warnings, logs } = await runCommand(
        Git,
        ['-g', path.join(cmdRoot, 'missing.txt'), '-s', cmdSrc, '-d', cmdDest],
        $$
      );
      // flags parsed and the command ran to completion; the provider rejected the missing git file
      expect(error).to.be.undefined;
      expect(exitCode).to.equal(0);
      expect(warnings).to.deep.equal([]);
      expect(logs).to.deep.equal(['Done.']);
      expect(await Utils.pathExists(cmdDest)).to.be.false;
    });

    describe('options file and required values', () => {
      const optionsFile = (): string => path.join(cmdRoot, 'options-new.json');

      it('-o with a missing path creates the file with defaults and processes nothing', async () => {
        const { error, exitCode } = await runCommand(Git, ['-o', optionsFile()], $$);
        expect(error).to.be.undefined;
        expect(exitCode).to.equal(0);
        expect(await Utils.pathExists(optionsFile())).to.be.true;
        expect(await Utils.pathExists(cmdDest)).to.be.false;
      });

      it('-o with a missing path returns the created options file path as the result', async () => {
        const { result } = await runCommand(Git, ['-o', optionsFile()], $$);
        expect(result).to.deep.equal({ optionsFileCreated: optionsFile() });
      });

      it('-o with an existing file warns about the ignored flags and uses the file values', async () => {
        await fs.writeFile(
          optionsFile(),
          JSON.stringify({ deltaFilePath: cmdGit, source: cmdSrc, destination: cmdDest, version: 1 })
        );
        const otherDest = path.join(cmdRoot, 'other-dest');
        const { error, warnings } = await runCommand(
          Git,
          ['-o', optionsFile(), '-s', path.join(cmdRoot, 'nope'), '-d', otherDest],
          $$
        );
        expect(error).to.be.undefined;
        expect(warnings.some((w) => w.includes('-o was specified: ignoring --source, --destination'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.true;
        expect(await Utils.pathExists(otherDest)).to.be.false;
      });

      it('-o with a file lacking the required values fails with Missing required value(s)', async () => {
        await fs.writeFile(optionsFile(), JSON.stringify({ version: 1 }));
        const { exitCode, warnings } = await runCommand(Git, ['-o', optionsFile()], $$);
        expect(exitCode).to.equal(1);
        expect(warnings.join('\n')).to.contain('Missing required value(s)');
      });

      it('fails with Missing required value(s) when -s, -d and -g are all missing', async () => {
        const { exitCode, warnings } = await runCommand(Git, [], $$);
        expect(exitCode).to.equal(1);
        expect(warnings.join('\n')).to.contain('Missing required value(s)');
      });

      it('fails with Missing required value(s) when only -g is missing', async () => {
        const { exitCode, warnings } = await runCommand(Git, ['-s', cmdSrc, '-d', cmdDest], $$);
        expect(exitCode).to.equal(1);
        expect(warnings.join('\n')).to.contain('Missing required value(s)');
        expect(await Utils.pathExists(cmdDest)).to.be.false;
      });
    });

    describe('failures and paths', () => {
      afterEach(() => {
        sinon.restore();
      });

      it('ends with exit code 1 when the provider diff throws', async () => {
        sinon.stub(Git.gitDeltaProvider.prototype, 'diff').callsFake(async function* () {
          yield* [];
          throw new Error('diff boom');
        });
        const { exitCode } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest], $$);
        expect(exitCode).to.equal(1);
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.false;
      });

      it('places files at <dest>/<path relative to source> for a relative -s', async () => {
        const relSrc = path.relative(process.cwd(), cmdSrc);
        expect(path.isAbsolute(relSrc)).to.be.false;
        const { error, exitCode } = await runCommand(Git, ['-g', cmdGit, '-s', relSrc, '-d', cmdDest], $$);
        expect(error).to.be.undefined;
        expect(exitCode).to.equal(0);
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls-meta.xml'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, relSrc))).to.be.false;
      });
    });

    describe('flags (no options file)', () => {
      const fooPath =(): string => path.join(cmdSrc, 'classes', 'Foo.cls');

      it('-i/--ignore excludes the files listed in the ignore file', async () => {
        const ignore = path.join(cmdRoot, 'ignore.txt');
        await fs.writeFile(ignore, `${fooPath()}${Constants.EOL}`);
        const { error } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest, '-i', ignore], $$);
        expect(error).to.be.undefined;
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.false;
      });

      it('-r/--deletereport writes deleted files to the report file', async () => {
        const gone = path.join(cmdSrc, 'classes', 'Gone.cls');
        await fs.writeFile(cmdGit, `D	${gone}${Constants.EOL}`);
        const report = path.join(cmdRoot, 'deleted.txt');
        const { error } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest, '-r', report], $$);
        expect(error).to.be.undefined;
        const content = await fs.readFile(report, 'utf8');
        expect(Utils.normalizePath(content.trim())).to.equal(Utils.normalizePath(gone));
      });

      it('-f/--force copies the listed entries along with their sibling files', async () => {
        await fs.writeFile(
          cmdGit,
          `M	${fooPath()}${Constants.EOL}M	${path.join(cmdSrc, 'classes', 'Bar.cls')}${Constants.EOL}`
        );
        const force = path.join(cmdRoot, 'force.txt');
        await fs.writeFile(force, `${fooPath()}${Constants.EOL}`);
        const { error, exitCode } = await runCommand(
          Git,
          ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest, '-f', force],
          $$
        );
        expect(error).to.be.undefined;
        expect(exitCode).to.equal(0);
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Bar.cls'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, 'classes', 'Foo.cls-meta.xml'))).to.be.true;
      });

      it('only copies the changed file without -a', async () => {
        await fs.mkdir(path.join(cmdSrc, 'bundles', 'one'), { recursive: true });
        await fs.writeFile(path.join(cmdSrc, 'bundles', 'one', 'a.txt'), 'a');
        await fs.writeFile(path.join(cmdSrc, 'bundles', 'one', 'b.txt'), 'b');
        await fs.writeFile(cmdGit, `M	${path.join(cmdSrc, 'bundles', 'one', 'a.txt')}${Constants.EOL}`);
        const { error } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest], $$);
        expect(error).to.be.undefined;
        expect(await Utils.pathExists(path.join(cmdDest, 'bundles', 'one', 'a.txt'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, 'bundles', 'one', 'b.txt'))).to.be.false;
      });

      it('-a/--copyfulldir copies the whole directory below the named folder', async () => {
        await fs.mkdir(path.join(cmdSrc, 'bundles', 'one'), { recursive: true });
        await fs.writeFile(path.join(cmdSrc, 'bundles', 'one', 'a.txt'), 'a');
        await fs.writeFile(path.join(cmdSrc, 'bundles', 'one', 'b.txt'), 'b');
        await fs.writeFile(cmdGit, `M	${path.join(cmdSrc, 'bundles', 'one', 'a.txt')}${Constants.EOL}`);
        const { error } = await runCommand(Git, ['-g', cmdGit, '-s', cmdSrc, '-d', cmdDest, '-a', 'bundles'], $$);
        expect(error).to.be.undefined;
        expect(await Utils.pathExists(path.join(cmdDest, 'bundles', 'one', 'b.txt'))).to.be.true;
      });
    });
  });
});
