import { expect } from 'chai';
import { OptionsFactory } from '../../src/helpers/options-factory.js';
import SchemaOptions from '../../src/helpers/schema-options.js';
import Utils from '../../src/helpers/utils.js';
import { TestOptions } from './options.test.js';
import Setup from './setup.js';

const optionsPath = Setup.getTmpPath('options-factory-options.json');
describe('OptionsFactory Tests', () => {
  beforeEach('Cleanup', async () => {
    await Utils.deleteFile(optionsPath);
  });
  it('Can Handle Null', async () => {
    expect(await OptionsFactory.get(null as unknown as new () => SchemaOptions)).to.be.null;
    expect(await OptionsFactory.get(SchemaOptions)).to.not.be.undefined;
    expect(await OptionsFactory.get(SchemaOptions, null as unknown as string | undefined)).to.not.be.undefined;
  });
  it('Load method is invoked', async () => {
    const options = await OptionsFactory.get(SchemaOptions);
    expect(options!.outputDefMap).to.be.instanceOf(Map);
    expect(options!.outputDefMap.size).to.not.equal(0);
  });
  it('Creates Options File', async () => {
    const options = await OptionsFactory.get(SchemaOptions, optionsPath);
    expect(options).to.not.be.undefined;

    const fileExists = await Utils.pathExists(optionsPath);
    expect(fileExists).to.be.true;
  });
  it('Throws on Null Options File', async () => {
    try {
      await OptionsFactory.set(new TestOptions(), null as unknown as string);
      expect.fail();
    } catch (err) {
      expect((err as Error).message).to.contain('You must specify an optionsFilePath.');
    }
  });
  it('Sets Options File', async () => {
    const options = new TestOptions();
    await OptionsFactory.set(options, optionsPath);
    expect(options).to.not.be.undefined;

    const fileExists = await Utils.pathExists(optionsPath);
    expect(fileExists).to.be.true;
  });
});
