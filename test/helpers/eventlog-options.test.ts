import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { EventLogOptions } from '../../src/helpers/eventlog-options.js';
import { OptionsFactory } from '../../src/helpers/options-factory.js';
import Setup from './setup.js';

describe('EventLogOptions Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('eventlog-options');
  });

  const dir = Setup.suiteTmp('eventlog-options');
  const optionsPath = path.join(dir, 'options.json');

  beforeEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('loads the defaults', async () => {
    const options = new EventLogOptions();
    await options.loadDefaults();
    expect(options.soqlQuery).to.equal(
      "SELECT Id, EventType, LogFile, LogDate, LogFileLength FROM EventLogFile WHERE LogDate>Yesterday AND EventType='ContentTransfer'"
    );
    expect(options.outputFolder).to.equal('./');
  });

  it('writes a default options file when the file does not exist', async () => {
    const options = await OptionsFactory.get(EventLogOptions, optionsPath);
    expect(options!.outputFolder).to.equal('./');
    const saved = JSON.parse(await fs.readFile(optionsPath, 'utf8'));
    expect(saved).to.deep.equal({ soqlQuery: options!.soqlQuery, outputFolder: './' });
  });

  it('reads an existing options file', async () => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(optionsPath, JSON.stringify({ soqlQuery: 'SELECT Id FROM EventLogFile', outputFolder: 'out' }));
    const options = await OptionsFactory.get(EventLogOptions, optionsPath);
    expect(options!.soqlQuery).to.equal('SELECT Id FROM EventLogFile');
    expect(options!.outputFolder).to.equal('out');
  });

  it('serializes defaults for missing values', async () => {
    const options = new EventLogOptions();
    await options.save(optionsPath);
    const saved = JSON.parse(await fs.readFile(optionsPath, 'utf8'));
    expect(saved.outputFolder).to.equal('./');
    expect(saved.soqlQuery).to.include('FROM EventLogFile');
  });

  it('rejects an options file that is not valid JSON', async () => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(optionsPath, '{ not json');
    let message = '';
    try {
      await OptionsFactory.get(EventLogOptions, optionsPath);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).to.not.equal('');
  });
});
