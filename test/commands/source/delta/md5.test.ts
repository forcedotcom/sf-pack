import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import Setup from '../../../helpers/setup.js';
import { MockTestContext } from '../../../helpers/mock-org.js';
import { runCommand } from '../../../helpers/command-test.js';
import { DeltaOptions } from '../../../../src/helpers/delta-options.js';
import Utils from '../../../../src/helpers/utils.js';
import Constants from '../../../../src/helpers/constants.js';
import Md5 from '../../../../src/commands/source/delta/md5.js';

const bogusMd5FilePath = 'bogus_' + Setup.md5FilePath;
let md5Provider: InstanceType<typeof Md5.md5DeltaProvider>;
let testFilesCreated = 0;

describe('Md5DeltaProvider Tests', function () {
  beforeEach(async () => {
    md5Provider = new Md5.md5DeltaProvider();
    testFilesCreated = 0;
    for await (const testFile of Setup.createTestFiles(Setup.sourceRoot)) {
      expect(testFile).is.not.null;
      testFilesCreated++;
    }

    if (await Utils.pathExists(bogusMd5FilePath)) {
      await fs.unlink(bogusMd5FilePath);
    }
  });

  it('Has Name', function () {
    expect(md5Provider.name).equals('md5');
  });

  it('Has deltaLineToken', function () {
    expect(md5Provider.deltaLineToken).equals('=');
  });

  describe('loadDeltaFile Tests', function () {
    it('Can handle null', async function () {
      expect(md5Provider.deltas.size).equals(0);
      await md5Provider.loadDeltaFile(null as unknown as string);
      expect(md5Provider.deltas.size).equals(0);
    });
    it('Can load md5 diff file', async function () {
      expect(md5Provider.deltas.size).equals(0);
      await md5Provider.loadDeltaFile(Setup.md5FilePath);
      expect(md5Provider.deltas.size).not.equals(0);
    });
    it("Can't handle missing md5 diff file", async function () {
      expect(md5Provider.deltas.size).equals(0);
      await md5Provider.loadDeltaFile(bogusMd5FilePath);
      expect(md5Provider.deltas.size).equals(0);
    });
  });

  describe('diff Tests', function () {
    it('Can build missing md5 file', async function () {
      md5Provider.deltaOptions.deltaFilePath = bogusMd5FilePath;
      await md5Provider.loadDeltaFile();
      expect(md5Provider.deltas.size).equals(0);
      const diffSet = new Set();
      for await (const diff of md5Provider.diff(Setup.sourceRoot)) {
        diffSet.add(diff);
      }
      // since there was no hash file - there were no deltas returned as they are all new
      expect(diffSet.size).not.equals(0);
      // we should have hash entries though
      expect(diffSet.size).equals(md5Provider.deltas.size);
    });
    it('Can diff', async function () {
      md5Provider.deltaOptions.deltaFilePath = Setup.md5FilePath;
      expect(md5Provider.deltas.size).equals(0);
      const diffSet = new Set();
      for await (const diff of md5Provider.diff(Setup.sourceRoot)) {
        diffSet.add(diff);
      }
      // since there was no hash file - there were no deltas returned as they are all new
      expect(diffSet.size).not.equals(0);
      // we should have hash entries though
      expect(diffSet.size).equals(md5Provider.deltas.size);
    });
    it('Can run', async function () {
      const deltaOptions = new DeltaOptions();
      deltaOptions.deltaFilePath = Setup.md5FilePath;
      deltaOptions.source = Setup.sourceRoot;
      deltaOptions.destination = Setup.destinationRoot;

      const metrics = await md5Provider.run(deltaOptions);

      expect(metrics.Copy).equals(testFilesCreated);
    });
  });
  describe('validateDeltaOptions Tests', function () {
    it('Checks missing minimum required', async function () {
      const deltaOptions = new DeltaOptions();

      // NOT OK
      expect(await md5Provider.validateDeltaOptions(deltaOptions)).to.equal('No delta -s(ource) specified.');

      // OK
      deltaOptions.deltaFilePath = Setup.md5FilePath;
      expect(await md5Provider.validateDeltaOptions(deltaOptions)).to.equal('No delta -s(ource) specified.');

      // OK
      deltaOptions.source = Setup.sourceRoot;
      expect(await md5Provider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.destination = Setup.destinationRoot;
      expect(await md5Provider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.forceFile = 'force.txt';
      expect(await md5Provider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.ignoreFile = 'ignore.txt';
      expect(await md5Provider.validateDeltaOptions(deltaOptions)).to.be.null;

      // OK
      deltaOptions.deleteReportFile = 'delete.txt';
      expect(await md5Provider.validateDeltaOptions(deltaOptions)).to.be.null;
    });
  });

  describe('command', function () {
    const $$ = new MockTestContext();
    const cmdRoot = path.join(Setup.tmpPath, 'delta-gaps-md5-cmd');
    const cmdSrc = path.join(cmdRoot, 'src');
    const cmdDest = path.join(cmdRoot, 'dest');
    const cmdMd5 = path.join(cmdRoot, 'hashes', 'md5.txt');

    beforeEach(async () => {
      await fs.rm(cmdRoot, { recursive: true, force: true });
      await fs.mkdir(cmdSrc, { recursive: true });
      await fs.writeFile(path.join(cmdSrc, 'one.txt'), '1');
    });
    afterEach(async () => {
      await fs.rm(cmdRoot, { recursive: true, force: true });
    });

    it('copies new files and creates the md5 file', async () => {
      const result = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest], $$);
      expect(result.error).to.be.undefined;
      expect(result.exitCode).to.equal(0);
      expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.true;
      expect(await fs.readFile(cmdMd5, 'utf8')).to.match(/one\.txt=[0-9a-f]{32}/);
    });

    it('returns the copy metrics as the command result', async () => {
      const { result } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest], $$);
      expect(result).to.deep.equal({ Copy: 1, Del: 0, None: 0, Ign: 0 });
    });

    it('--check copies nothing and does not create the md5 file (dry run)', async () => {
      const result = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '--check'], $$);
      expect(result.error).to.be.undefined;
      expect(result.exitCode).to.equal(0);
      expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.false;
      expect(await Utils.pathExists(cmdMd5)).to.be.false;
    });

    it('--check leaves an existing md5 file unchanged', async () => {
      await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
      const hashes = `${path.join(cmdSrc, 'one.txt')}=00000000000000000000000000000000${Constants.EOL}`;
      await fs.writeFile(cmdMd5, hashes);
      const result = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '-c'], $$);
      expect(result.error).to.be.undefined;
      expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.false;
      expect(await fs.readFile(cmdMd5, 'utf8')).to.equal(hashes);
    });

    it('without --check a modified file is copied and the md5 file is updated', async () => {
      await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
      await fs.writeFile(cmdMd5, `${path.join(cmdSrc, 'one.txt')}=00000000000000000000000000000000${Constants.EOL}`);
      const result = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest], $$);
      expect(result.error).to.be.undefined;
      expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.true;
      expect(await fs.readFile(cmdMd5, 'utf8')).to.contain('c4ca4238a0b923820dcc509a6f75849b');
    });

    it('copies nothing when the files match the existing md5 file', async () => {
      await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
      // md5 of '1'
      const hashes = `${path.join(cmdSrc, 'one.txt')}=c4ca4238a0b923820dcc509a6f75849b${Constants.EOL}`;
      await fs.writeFile(cmdMd5, hashes);
      const result = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest], $$);
      expect(result.exitCode).to.equal(0);
      expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.false;
      expect(await fs.readFile(cmdMd5, 'utf8')).to.equal(hashes);
    });

    it('takes its settings from an options file', async () => {
      const optionsFile = path.join(cmdRoot, 'options.json');
      await fs.writeFile(
        optionsFile,
        JSON.stringify({ deltaFilePath: cmdMd5, source: cmdSrc, destination: cmdDest, version: 1 })
      );
      const { error } = await runCommand(Md5, ['-o', optionsFile], $$);
      expect(error).to.be.undefined;
      expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.true;
      expect(await Utils.pathExists(cmdMd5)).to.be.true;
    });

    describe('options file and required values', () => {
      const optionsFile = (): string => path.join(cmdRoot, 'options-new.json');

      it('-o with a missing path creates the file with defaults and processes nothing', async () => {
        const { error, exitCode } = await runCommand(Md5, ['-o', optionsFile()], $$);
        expect(error).to.be.undefined;
        expect(exitCode).to.equal(0);
        expect(await Utils.pathExists(optionsFile())).to.be.true;
        expect(await Utils.pathExists(cmdDest)).to.be.false;
        expect(await Utils.pathExists(cmdMd5)).to.be.false;
      });

      it('-o with a missing path returns the created options file path as the result', async () => {
        const { result } = await runCommand(Md5, ['-o', optionsFile()], $$);
        expect(result).to.deep.equal({ optionsFileCreated: optionsFile() });
      });

      it('-o with an existing file warns about the ignored flags and uses the file values', async () => {
        await fs.writeFile(
          optionsFile(),
          JSON.stringify({ deltaFilePath: cmdMd5, source: cmdSrc, destination: cmdDest, version: 1 })
        );
        const otherDest = path.join(cmdRoot, 'other-dest');
        const { error, warnings } = await runCommand(
          Md5,
          ['-o', optionsFile(), '-s', path.join(cmdRoot, 'nope'), '-d', otherDest],
          $$
        );
        expect(error).to.be.undefined;
        expect(warnings.some((w) => w.includes('-o was specified: ignoring --source, --destination'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.true;
        expect(await Utils.pathExists(otherDest)).to.be.false;
      });

      it('-o with a file lacking the required values fails with Missing required value(s)', async () => {
        await fs.writeFile(optionsFile(), JSON.stringify({ version: 1 }));
        const { exitCode, warnings } = await runCommand(Md5, ['-o', optionsFile()], $$);
        expect(exitCode).to.equal(1);
        expect(warnings.join('\n')).to.contain('Missing required value(s)');
      });

      it('fails with Missing required value(s) when -s, -d and -m are all missing', async () => {
        const { exitCode, warnings } = await runCommand(Md5, [], $$);
        expect(exitCode).to.equal(1);
        expect(warnings.join('\n')).to.contain('Missing required value(s)');
      });

      it('fails with Missing required value(s) when only -m is missing', async () => {
        const { exitCode, warnings } = await runCommand(Md5, ['-s', cmdSrc, '-d', cmdDest], $$);
        expect(exitCode).to.equal(1);
        expect(warnings.join('\n')).to.contain('Missing required value(s)');
        expect(await Utils.pathExists(cmdDest)).to.be.false;
      });
    });

    describe('hash file handling', () => {
      it('round-trips a file name containing = (second run reports no change)', async () => {
        await fs.writeFile(path.join(cmdSrc, 'a=b.txt'), 'x');
        const first = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest], $$);
        expect(first.error).to.be.undefined;
        expect(await Utils.pathExists(path.join(cmdDest, 'a=b.txt'))).to.be.true;

        const dest2 = path.join(cmdRoot, 'dest2');
        const second = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', dest2], $$);
        expect(second.error).to.be.undefined;
        expect(second.exitCode).to.equal(0);
        expect(await Utils.pathExists(path.join(dest2, 'a=b.txt'))).to.be.false;
        expect(await Utils.pathExists(path.join(dest2, 'one.txt'))).to.be.false;
      });

      it('preserves hash entries that are outside the source', async () => {
        const outside = path.join(cmdRoot, 'elsewhere', 'x.txt');
        await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
        await fs.writeFile(cmdMd5, `${outside}=abc123${Constants.EOL}`);
        const delReport = path.join(cmdRoot, 'deleted.txt');
        const { error } = await runCommand(
          Md5,
          ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '-r', delReport],
          $$
        );
        expect(error).to.be.undefined;
        const content = await fs.readFile(cmdMd5, 'utf8');
        expect(content).to.contain(`${Utils.normalizePath(outside)}=abc123`);
        expect(content).to.match(/one\.txt=[0-9a-f]{32}/);
        // the outside entry is not a delete of ours
        expect(await Utils.pathExists(delReport)).to.be.false;
      });

      it('creates a missing hash file on the first run even when the source is empty', async () => {
        await fs.rm(path.join(cmdSrc, 'one.txt'));
        expect(await Utils.pathExists(cmdMd5)).to.be.false;
        const { error, exitCode } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest], $$);
        expect(error).to.be.undefined;
        expect(exitCode).to.equal(0);
        expect(await Utils.pathExists(cmdMd5)).to.be.true;
      });

      it('does not rewrite the hash file when nothing changed', async () => {
        await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
        const hashes = `${Utils.normalizePath(path.join(cmdSrc, 'one.txt'))}=c4ca4238a0b923820dcc509a6f75849b${Constants.EOL}`;
        await fs.writeFile(cmdMd5, hashes);
        const past = new Date(Date.now() - 60_000);
        await fs.utimes(cmdMd5, past, past);
        const before = (await fs.stat(cmdMd5)).mtimeMs;
        const { error } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest], $$);
        expect(error).to.be.undefined;
        expect(await fs.readFile(cmdMd5, 'utf8')).to.equal(hashes);
        expect((await fs.stat(cmdMd5)).mtimeMs).to.equal(before);
      });

      it('-c does not write or create the hash file even when files changed', async () => {
        const hashes = `${Utils.normalizePath(path.join(cmdSrc, 'one.txt'))}=00000000000000000000000000000000${Constants.EOL}`;
        await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
        await fs.writeFile(cmdMd5, hashes);
        const past = new Date(Date.now() - 60_000);
        await fs.utimes(cmdMd5, past, past);
        const before = (await fs.stat(cmdMd5)).mtimeMs;
        await fs.writeFile(path.join(cmdSrc, 'two.txt'), '2');
        const { error } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '-c'], $$);
        expect(error).to.be.undefined;
        expect(await fs.readFile(cmdMd5, 'utf8')).to.equal(hashes);
        expect((await fs.stat(cmdMd5)).mtimeMs).to.equal(before);

        const newMd5 = path.join(cmdRoot, 'newhashes', 'md5.txt');
        const second = await runCommand(Md5, ['-m', newMd5, '-s', cmdSrc, '-d', cmdDest, '-c'], $$);
        expect(second.error).to.be.undefined;
        expect(await Utils.pathExists(newMd5)).to.be.false;
        expect(await Utils.pathExists(path.dirname(newMd5))).to.be.false;
      });
    });

    describe('flags (no options file)', () => {
      const oneHash =(): string => `${path.join(cmdSrc, 'one.txt')}=c4ca4238a0b923820dcc509a6f75849b${Constants.EOL}`;
      const seedHashes = async (): Promise<void> => {
        await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
        await fs.writeFile(cmdMd5, oneHash());
      };

      it('-f/--force re-copies files that are unchanged', async () => {
        await seedHashes();
        const force = path.join(cmdRoot, 'force.txt');
        await fs.writeFile(force, path.join(cmdSrc, 'one.txt'));
        const { error } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '-f', force], $$);
        expect(error).to.be.undefined;
        expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.true;
      });

      it('-i/--ignore excludes new files listed in the ignore file', async () => {
        const ignore = path.join(cmdRoot, 'ignore.txt');
        await fs.writeFile(ignore, path.join(cmdSrc, 'one.txt'));
        const { error } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '-i', ignore], $$);
        expect(error).to.be.undefined;
        expect(await Utils.pathExists(path.join(cmdDest, 'one.txt'))).to.be.false;
      });

      it('-r/--deletereport lists files removed from the source', async () => {
        const gone = path.join(cmdSrc, 'gone.txt');
        await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
        await fs.writeFile(cmdMd5, `${gone}=abc${Constants.EOL}`);
        const report = path.join(cmdRoot, 'deleted.txt');
        const { error } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '-r', report], $$);
        expect(error).to.be.undefined;
        expect(Utils.normalizePath((await fs.readFile(report, 'utf8')).trim())).to.equal(Utils.normalizePath(gone));
      });

      it('-a/--copyfulldir copies the whole directory below the named folder', async () => {
        await fs.mkdir(path.join(cmdSrc, 'bundles', 'one'), { recursive: true });
        await fs.writeFile(path.join(cmdSrc, 'bundles', 'one', 'a.txt'), 'a');
        await fs.writeFile(path.join(cmdSrc, 'bundles', 'one', 'b.txt'), 'b');
        await fs.mkdir(path.dirname(cmdMd5), { recursive: true });
        await fs.writeFile(
          cmdMd5,
          `${oneHash()}${path.join(cmdSrc, 'bundles', 'one', 'b.txt')}=c81e728d9d4c2f636f067f89cc14862c${Constants.EOL}`
        );
        // a.txt is new (copied by hash diff); b.txt matches. -a pulls in the sibling.
        const { error } = await runCommand(Md5, ['-m', cmdMd5, '-s', cmdSrc, '-d', cmdDest, '-a', 'bundles'], $$);
        expect(error).to.be.undefined;
        expect(await Utils.pathExists(path.join(cmdDest, 'bundles', 'one', 'a.txt'))).to.be.true;
        expect(await Utils.pathExists(path.join(cmdDest, 'bundles', 'one', 'b.txt'))).to.be.true;
      });
    });
  });
});
