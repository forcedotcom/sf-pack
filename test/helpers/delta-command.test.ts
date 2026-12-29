import { expect } from 'chai';
import { DeltaCommandBase } from '../../src/helpers/delta-command.js';
import Constants from '../../src/helpers/constants.js';
import Utils from '../../src/helpers/utils.js';
import Setup from './setup.js';

const newConfig = (): Record<string, string | null> => ({
  source: 'source',
  destination: 'destination',
  force: 'force',
  ignore: 'ignore',
  deletereport: 'deleted',
  deltaFilePath: 'deltaFilePath',
  options: null,
  copyfulldir: null,
});

describe('DeltaCommand Tests', () => {
  describe('getFlagsConfig Tests', () => {
    it('Can Get Flags', () => {
      const testFlags = DeltaCommandBase.getFlagsConfig(null);
      validateFlags(testFlags);
    });
  });

  describe('getDeltaOptions Tests', () => {
    let config: Record<string, string | null>;
    beforeEach(() => {
      config = newConfig();
    });

    it('Can Handle Nulls', async () => {
      const deltaOptions = await DeltaCommandBase.getDeltaOptions(null);
      expect(deltaOptions).is.not.null;
      expect(deltaOptions.deltaFilePath).is.null;
      expect(deltaOptions.source).is.null;
      expect(deltaOptions.destination).is.null;
      expect(deltaOptions.forceFile).is.null;
      expect(deltaOptions.ignoreFile).is.null;
      expect(deltaOptions.fullCopyDirNames).is.not.null;
    });

    it('Can Parse Config', async () => {
      const deltaOptions = await DeltaCommandBase.getDeltaOptions(config);
      expect(deltaOptions.deltaFilePath).equals(config.deltaFilePath);
      expect(deltaOptions.source).equals(config.source);
      expect(deltaOptions.destination).equals(config.destination);
      expect(deltaOptions.forceFile).equals(config.force);
      expect(deltaOptions.ignoreFile).equals(config.ignore);
      expect(deltaOptions.deleteReportFile).equals(config.deletereport);
      expect(deltaOptions.fullCopyDirNames[0]).equals(Constants.DEFAULT_COPY_DIR_LIST[0]);
      expect(deltaOptions.fullCopyDirNames[1]).equals(Constants.DEFAULT_COPY_DIR_LIST[1]);
      expect(deltaOptions.fullCopyDirNames[2]).equals(Constants.DEFAULT_COPY_DIR_LIST[2]);
    });

    it('Can Load Options', async () => {
      config.options = Setup.getTmpPath(`delta-command-options-${Date.now()}-${Math.floor(Math.random() * 1e6)}.json`);
      const deltaOptions = await DeltaCommandBase.getDeltaOptions(config);
      expect(deltaOptions.deltaFilePath).equals('');
      expect(deltaOptions.source).equals('');
      expect(deltaOptions.destination).equals('');
      expect(deltaOptions.forceFile).equals('');
      expect(deltaOptions.ignoreFile).equals('');
      expect(deltaOptions.fullCopyDirNames[0]).equals(Constants.DEFAULT_COPY_DIR_LIST[0]);
      expect(deltaOptions.fullCopyDirNames[1]).equals(Constants.DEFAULT_COPY_DIR_LIST[1]);
      expect(deltaOptions.fullCopyDirNames[2]).equals(Constants.DEFAULT_COPY_DIR_LIST[2]);
      await Utils.deleteFile(config.options);
    });
    it('Is not a dry run by default', async () => {
      expect((await DeltaCommandBase.getDeltaOptions(config)).isDryRun).to.be.false;
      expect((await DeltaCommandBase.getDeltaOptions({ ...config, check: false })).isDryRun).to.be.false;
    });
    it('Maps the check flag to isDryRun', async () => {
      expect((await DeltaCommandBase.getDeltaOptions({ ...config, check: true })).isDryRun).to.be.true;
    });
    it('Maps the check flag to isDryRun when loading an options file', async () => {
      config.options = Setup.getTmpPath(`delta-command-options-${Date.now()}-${Math.floor(Math.random() * 1e6)}.json`);
      const deltaOptions = await DeltaCommandBase.getDeltaOptions({ ...config, check: true });
      expect(deltaOptions.isDryRun).to.be.true;
      await Utils.deleteFile(config.options);
    });
    it('Can Parse fullCopyDirNames Config', async () => {
      config.copyfulldir = 'dir1,dir2';
      const deltaOptions = await DeltaCommandBase.getDeltaOptions(config);
      expect(deltaOptions.fullCopyDirNames[0]).equals('dir1');
      expect(deltaOptions.fullCopyDirNames[1]).equals('dir2');
    });
  });

  function validateFlags(flagsConfig: any): void {
    expect(flagsConfig).to.be.an('object');
    expect(flagsConfig.options).to.be.an('object');
    expect(flagsConfig.options.char).equals('o');
    expect(flagsConfig.options.required).is.undefined;
    expect(flagsConfig.options.description).to.be.a('string').and.not.empty;

    expect(flagsConfig.source).to.be.an('object');
    expect(flagsConfig.source.char).equals('s');
    expect(flagsConfig.source.required).is.undefined;
    expect(flagsConfig.source.description).to.be.a('string').and.not.empty;

    expect(flagsConfig.destination).to.be.an('object');
    expect(flagsConfig.destination.char).equals('d');
    expect(flagsConfig.destination.required).is.undefined;
    expect(flagsConfig.destination.description).to.be.a('string').and.not.empty;

    expect(flagsConfig.force).to.be.an('object');
    expect(flagsConfig.force.char).equals('f');
    expect(flagsConfig.force.required).is.undefined;
    expect(flagsConfig.force.description).to.be.a('string').and.not.empty;

    expect(flagsConfig.ignore).to.be.an('object');
    expect(flagsConfig.ignore.char).equals('i');
    expect(flagsConfig.ignore.required).is.undefined;
    expect(flagsConfig.ignore.description).to.be.a('string').and.not.empty;

    expect(flagsConfig.deletereport).to.be.an('object');
    expect(flagsConfig.deletereport.char).equals('r');
    expect(flagsConfig.deletereport.required).is.undefined;
    expect(flagsConfig.deletereport.description).to.be.a('string').and.not.empty;

    expect(flagsConfig.check).to.be.an('object');
    expect(flagsConfig.check.char).equals('c');
    expect(flagsConfig.check.required).is.undefined;
    expect(flagsConfig.check.description).to.be.a('string').and.not.empty;
  }
});
