import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { UnmaskOptions } from '../../src/helpers/unmask-options.js';
import { OptionsFactory } from '../../src/helpers/options-factory.js';
import Utils from '../../src/helpers/utils.js';
import Setup from './setup.js';

const optionsPath = Setup.suiteTmp('unmask-options', 'options.json');

describe('UnmaskOptions Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('unmask-options');
  });

  afterEach(async () => {
    await Utils.deleteFile(optionsPath);
  });

  it('starts with the default user query and no sandboxes', () => {
    const options = new UnmaskOptions();
    expect(options.userQuery).to.equal('SELECT Id, username, IsActive, Email FROM User');
    expect(options.sandboxes.size).to.equal(0);
  });

  it('loadDefaults defines three sample sandboxes', async () => {
    const options = new UnmaskOptions();
    await options.loadDefaults();
    expect(Array.from(options.sandboxes.entries())).to.deep.equal([
      ['SNDBX1', ['test.user@salesforce.com.sndbx1']],
      ['SNDBX2', ['test.user@salesforce.com.sndbx2']],
      ['SNDBX3', ['test.user@salesforce.com.sndbx3']],
    ]);
  });

  it('serializes the query and sandboxes as an entries array', async () => {
    const options = new UnmaskOptions();
    options.userQuery = 'SELECT Id FROM User';
    options.sandboxes.set('DEV', ['a@b.c', 'd@e.f']);
    expect(JSON.parse(await options.serialize())).to.deep.equal({
      userQuery: 'SELECT Id FROM User',
      sandboxes: [['DEV', ['a@b.c', 'd@e.f']]],
    });
  });

  it('deserializes sandboxes and a custom user query', async () => {
    const options = new UnmaskOptions();
    await options.deserialize(
      JSON.stringify({ userQuery: 'SELECT Id FROM User WHERE IsActive = true', sandboxes: [['QA', ['q@x.y']]] })
    );
    expect(options.userQuery).to.equal('SELECT Id FROM User WHERE IsActive = true');
    expect(Array.from(options.sandboxes.entries())).to.deep.equal([['QA', ['q@x.y']]]);
  });

  it('keeps the default query when the serialized options do not have one', async () => {
    const options = new UnmaskOptions();
    await options.deserialize(JSON.stringify({ sandboxes: [['QA', ['q@x.y']]] }));
    expect(options.userQuery).to.equal(UnmaskOptions.defaultUserQuery);
    expect(options.sandboxes.get('QA')).to.deep.equal(['q@x.y']);
  });

  it('rejects invalid JSON', async () => {
    let message = '';
    try {
      await new UnmaskOptions().deserialize('{ nope');
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).to.contain('JSON');
  });

  it('round trips through the options factory file', async () => {
    const options = new UnmaskOptions();
    options.userQuery = 'SELECT Id FROM User LIMIT 1';
    options.sandboxes.set('UAT', ['u@a.t']);
    await OptionsFactory.set(options, optionsPath);

    const loaded = await OptionsFactory.get(UnmaskOptions, optionsPath);
    expect(loaded!.userQuery).to.equal('SELECT Id FROM User LIMIT 1');
    expect(Array.from(loaded!.sandboxes.entries())).to.deep.equal([['UAT', ['u@a.t']]]);
  });

  it('writes defaults to a new options file', async () => {
    const loaded = await OptionsFactory.get(UnmaskOptions, optionsPath);
    expect(loaded!.sandboxes.size).to.equal(3);
    const saved = JSON.parse(await fs.readFile(optionsPath, 'utf8'));
    expect(saved.sandboxes).to.have.length(3);
  });

  it('resolves (rather than hanging) when deserializing an empty string', async () => {
    const options = new UnmaskOptions();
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
