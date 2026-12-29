import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { XPathOptions } from '../../src/helpers/xpath-options.js';
import { OptionsFactory } from '../../src/helpers/options-factory.js';
import Utils from '../../src/helpers/utils.js';
import Setup from './setup.js';

const optionsPath = Setup.suiteTmp('xpath-options', 'options.json');

describe('XPathOptions Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('xpath-options');
  });

  afterEach(async () => {
    await Utils.deleteFile(optionsPath);
  });

  it('starts with no rules', () => {
    expect(new XPathOptions().rules.size).to.equal(0);
  });

  it('loadDefaults defines the profile rules', async () => {
    const options = new XPathOptions();
    await options.loadDefaults();
    expect(Array.from(options.rules.keys())).to.deep.equal(['force-app/main/default/profiles/*.profile-meta.xml']);
    const rules = options.rules.get('force-app/main/default/profiles/*.profile-meta.xml');
    expect(rules!.map((r) => r.name)).to.deep.equal(['Bad FieldPermissions', 'Bad UserPermissions']);
    expect(rules![0].xPath).to.contain('fieldPermissions');
    expect(rules![0].values).to.include('Account.CleanStatus');
    expect(rules![1].xPath).to.contain('userPermissions');
    expect(rules![1].values).to.include('WorkDotComUserPerm');
  });

  it('round trips rules through an options file', async () => {
    const options = new XPathOptions();
    options.rules.set('a/*.xml', [{ name: 'r1', xPath: '//x', values: ['1', '2'] }]);
    await OptionsFactory.set(options, optionsPath);

    const saved = JSON.parse(await fs.readFile(optionsPath, 'utf8'));
    expect(saved).to.deep.equal([['a/*.xml', [{ name: 'r1', xPath: '//x', values: ['1', '2'] }]]]);

    const loaded = await OptionsFactory.get(XPathOptions, optionsPath);
    expect(Array.from(loaded!.rules.entries())).to.deep.equal([
      ['a/*.xml', [{ name: 'r1', xPath: '//x', values: ['1', '2'] }]],
    ]);
  });

  it('writes the default rules to a new options file', async () => {
    const loaded = await OptionsFactory.get(XPathOptions, optionsPath);
    expect(loaded!.rules.size).to.equal(1);
    expect(await Utils.pathExists(optionsPath)).to.be.true;
  });

  it('rejects an options file that is not valid JSON', async () => {
    await fs.mkdir(Setup.suiteTmp('xpath-options'), { recursive: true });
    await fs.writeFile(optionsPath, '{ nope');
    let message = '';
    try {
      await OptionsFactory.get(XPathOptions, optionsPath);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).to.contain('JSON');
  });

  it('resolves (rather than hanging) when deserializing an empty string', async () => {
    const options = new XPathOptions();
    let timer: NodeJS.Timeout;
    const result = await Promise.race([
      (options as unknown as { deserialize(s: string): Promise<void> }).deserialize(''),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve('hung'), 500);
      }),
    ]).finally(() => clearTimeout(timer));
    expect(result).to.be.undefined;
  });
});
