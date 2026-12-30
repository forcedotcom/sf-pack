import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import Template from '../../../src/commands/schema/template.js';
import Utils from '../../../src/helpers/utils.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';
import Setup from '../../helpers/setup.js';

const accountDescribe = {
  name: 'Account',
  fields: [
    { name: 'Name', label: 'Account Name', type: 'string', length: 255, createable: true },
    { name: 'Id', label: 'Account ID', type: 'id', length: 18, createable: false },
    { name: 'Contact_Email__c', label: 'Contact Email', type: 'email', length: 80, createable: true },
    {
      name: 'Rating',
      label: 'Account Rating',
      type: 'picklist',
      createable: true,
      picklistValues: [
        { value: 'Inactive', active: false },
        { value: 'Hot', active: true },
      ],
    },
  ],
};

describe('schema template command Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('schema-template');
  });

  const $$ = new MockTestContext();
  const outDir = Setup.suiteTmp('schema-template');
  const reportPath = path.join(outDir, 'tpl.csv');
  let mockOrg: MockOrg;

  const readCsv = async (file: string): Promise<string> => (await Utils.readFile(file))!;

  beforeEach(async () => {
    await Utils.mkDirPath(outDir);
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  afterEach(async () => {
    await Utils.deleteDirectory(outDir);
  });

  it('does nothing without -m', async () => {
    const { logs, warnings, exitCode } = await runCommand(Template, ['-r', reportPath], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Nothing to do - no Metadata Types specified (-m).');
    expect(mockOrg.describeCalls).to.deep.equal([]);
  });

  it('writes one CSV per object with sorted, non-excluded fields and generated values', async () => {
    mockOrg.onDescribe('Account', accountDescribe);

    const { logs, warnings, exitCode } = await runCommand(Template, ['-m', 'Account', '-r', reportPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(mockOrg.describeCalls).to.deep.equal(['Account']);
    expect(logs).to.include('Gathering (1/1) Account schema...');
    // createable=false fields are excluded by the default rule
    expect(logs).to.include("Skipping field 'Id' due to exclude rule (options)");
    const csvPath = path.join(outDir, 'tpl.Account.csv');
    expect(logs).to.include(`Writing ${path.resolve(csvPath)}`);

    const csv = await readCsv(csvPath);
    const [header, values] = csv.trim().split(/\r?\n/);
    // alphabetical by api name: Contact_Email__c, Name, Rating
    expect(header).to.equal('"Contact Email","Account Name","Account Rating"');
    expect(values).to.equal('"Contact_Email__c@ContactEmail.email.org","Name","Hot"');
  });

  it('returns the CSV paths written as the result', async () => {
    mockOrg.onDescribe('Account', accountDescribe);

    const { result, exitCode } = await runCommand(Template, ['-m', 'Account', '-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(result).to.deep.equal({ reportPaths: [path.resolve(path.join(outDir, 'tpl.Account.csv'))] });
  });

  it('logs a FAILED message for an object that cannot be described and still writes the others', async () => {
    mockOrg.onDescribe('Account', accountDescribe);
    mockOrg.onDescribe('Bogus__c', new Error('The requested resource does not exist'));

    const { logs, exitCode } = await runCommand(Template, ['-m', 'Bogus__c,Account', '-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs).to.include('Gathering (1/2) Bogus__c schema...');
    expect(logs).to.include('Gathering (2/2) Account schema...');
    expect(logs.some((l) => l.startsWith('FAILED: ') && l.includes('The requested resource does not exist'))).to.be
      .true;
    expect(await readCsv(path.join(outDir, 'tpl.Account.csv'))).to.not.equal('');
    expect(await Utils.pathExists(path.join(outDir, 'tpl.Bogus__c.csv'))).to.be.false;
  });

  it('does not use -o as the alias of --options (it belongs to target-org)', () => {
    expect(Template.flags.options.char).to.equal(undefined);
  });

  it('writes a type that is requested twice (different case) only once', async () => {
    mockOrg.onDescribe('Account', accountDescribe);
    mockOrg.onDescribe('account', accountDescribe);

    const { exitCode, logs } = await runCommand(Template, ['-m', 'Account,account', '-r', reportPath], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(logs.filter((l) => l.startsWith('Writing '))).to.have.length(1);
  });

  it('substitutes {ORG} in a user supplied -r path', async () => {
    mockOrg.onDescribe('Account', accountDescribe);

    const { exitCode, logs } = await runCommand(
      Template,
      ['-m', 'Account', '-r', path.join(outDir, 'tpl-{ORG}.csv')],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(0);
    expect(logs.some((l) => l.startsWith('Writing ') && !l.includes('{ORG}') && l.includes('.Account.csv'))).to.be.true;
  });

  it('applies the exclude rules of the -o options file and saves them back', async () => {
    const optionsFile = path.join(outDir, 'template-options.json');
    await fs.writeFile(optionsFile, JSON.stringify({ metaDataTypes: [], excludeRules: [['type', 'picklist']] }));
    mockOrg.onDescribe('Account', accountDescribe);

    const { logs, exitCode, warnings } = await runCommand(
      Template,
      ['-m', 'Account', '-r', reportPath, '--options', optionsFile],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include("Skipping field 'Rating' due to exclude rule (options)");
    expect(logs).to.not.include("Skipping field 'Id' due to exclude rule (options)");
    const csv = await readCsv(path.join(outDir, 'tpl.Account.csv'));
    expect(csv.split(/\r?\n/)[0]).to.equal('"Contact Email","Account ID","Account Name"');

    const saved = JSON.parse((await Utils.readFile(optionsFile))!);
    expect(saved.excludeRules).to.deep.equal([['type', 'picklist']]);
  });

  it('logs the created-defaults message and does no work when --options does not exist', async () => {
    const missing = path.join(outDir, 'missing-template-options.json');
    mockOrg.onDescribe('Account', accountDescribe);

    const { logs, warnings, exitCode } = await runCommand(
      Template,
      ['-m', 'Account', '-r', reportPath, '--options', missing],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include(`Created default options file: ${missing}. Update it and re-run the command.`);
    expect(JSON.parse((await Utils.readFile(missing))!)).to.be.an('object');
    expect(mockOrg.describeCalls).to.deep.equal([]);
    expect(mockOrg.soql).to.deep.equal([]);
    expect(mockOrg.connectionRequests).to.deep.equal([]);
    expect(await Utils.pathExists(path.join(outDir, 'tpl.Account.csv'))).to.be.false;
    expect(await Utils.pathExists(reportPath)).to.be.false;
  });

  it('creates the default options file when -o does not exist', async () => {
    const optionsFile = path.join(outDir, 'new-options.json');
    mockOrg.onDescribe('Account', accountDescribe);

    const { exitCode, warnings } = await runCommand(Template, ['-m', 'Account', '-r', reportPath, '--options', optionsFile], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    const saved = JSON.parse((await Utils.readFile(optionsFile))!);
    expect(saved.excludeRules).to.deep.equal([['createable', false]]);
  });
});
