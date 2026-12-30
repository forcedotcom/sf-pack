import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { readFile, utils } from 'xlsx';
import Dictionary from '../../../src/commands/schema/dictionary.js';
import Utils from '../../../src/helpers/utils.js';
import Constants from '../../../src/helpers/constants.js';
import '../../../src/helpers/office.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';
import Setup from '../../helpers/setup.js';

const fieldDefs = [
  'SObjectName|schema.name',
  'Name|ctx.name',
  'Description|EntityDefinition.Description',
  'Label|ctx.label',
];

const vrDefs = ['DeveloperName|name', 'Active|active', 'ErrorMessage|errorMessage', 'Formula|errorConditionFormula'];

const accountDescribe = {
  name: 'Account',
  fields: [
    { name: 'Name', label: 'Account Name' },
    { name: 'Industry', label: 'Industry' },
  ],
};

describe('schema dictionary command Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('schema-dictionary');
  });

  const $$ = new MockTestContext();
  const outDir = path.resolve(Setup.suiteTmp('schema-dictionary', 'out'));
  const reportPath = path.join(outDir, 'dictionary.xlsx');
  const optionsFile = path.join(outDir, 'options.json');
  const cwdDir = path.resolve(Setup.suiteTmp('schema-dictionary', 'cwd'));
  const originalCwd = process.cwd();
  let mockOrg: MockOrg;

  const writeOptions = (options: Record<string, unknown> = {}): Promise<void> =>
    fs.writeFile(
      optionsFile,
      JSON.stringify({
        includeCustomObjectNames: ['Account'],
        excludeCustomObjectNames: [],
        excludeFieldIfTrueFilter: '',
        includeValidationRules: false,
        outputDefMap: [['fields', fieldDefs]],
        ...options,
      })
    );

  const readSheets = (file = reportPath): Record<string, any[][]> => {
    const workbook = readFile(file);
    const sheets: Record<string, any[][]> = {};
    for (const name of workbook.SheetNames) {
      sheets[name] = utils.sheet_to_json<any[]>(workbook.Sheets[name], { header: 1, defval: '' });
    }
    return sheets;
  };

  // the command writes its intermediate file relative to the cwd, which is moved under the tmp path
  const tmpSchemaFile = (): string => path.join(cwdDir, `schema-${mockOrg.testData.username}.tmp`);

  const mockEntityDefinition = (): void => {
    mockOrg
      .onQuery(/FROM EntityDefinition/, [{ QualifiedApiName: 'Account', DurableId: 'Account' }])
      .onQuery(/FROM FieldDefinition/, [{ QualifiedApiName: 'Name', Description: 'The account name' }]);
  };

  beforeEach(async () => {
    await Utils.mkDirPath(outDir);
    await Utils.mkDirPath(cwdDir);
    process.chdir(cwdDir);
    mockOrg = new MockOrg($$);
    await mockOrg.init();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await Utils.deleteDirectory(outDir);
    await fs.rm(cwdDir, { recursive: true, force: true });
  });

  it('fails the command when the intermediate file cannot be written', async () => {
    await writeOptions();
    mockOrg.onDescribe('Account', accountDescribe);
    mockEntityDefinition();
    // a directory in place of the tmp file makes the write stream fail to open
    await fs.mkdir(tmpSchemaFile());

    const { warnings, exitCode } = await runCommand(
      Dictionary,
      ['-r', reportPath, '--options', optionsFile],
      $$,
      mockOrg
    );

    expect(exitCode).to.equal(1);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.match(/EISDIR|illegal operation on a directory/i);
    expect(await Utils.pathExists(reportPath)).to.be.false;
  });

  it('creates the default options file and does no work when --options does not exist', async () => {
    const missing = path.join(outDir, 'missing-options.json');
    const { logs, warnings, exitCode } = await runCommand(Dictionary, ['-r', reportPath, '--options', missing], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include(`Created default options file: ${missing}. Update it and re-run the command.`);
    expect(JSON.parse(await fs.readFile(missing, 'utf8'))).to.be.an('object');
    expect(mockOrg.soql).to.deep.equal([]);
    expect(mockOrg.describeCalls).to.deep.equal([]);
    expect(mockOrg.connectionRequests).to.deep.equal([]);
    expect(await Utils.pathExists(reportPath)).to.be.false;
    expect(await Utils.pathExists(tmpSchemaFile())).to.be.false;
  });

  it('does not use -o as the alias of --options (it belongs to target-org)', () => {
    expect(Dictionary.flags.options.char).to.equal(undefined);
  });

  it('writes a workbook from describe results merged with EntityDefinition/FieldDefinition values', async () => {
    await writeOptions();
    mockOrg.onDescribe('Account', accountDescribe);
    mockEntityDefinition();

    const { logs, warnings, exitCode } = await runCommand(
      Dictionary,
      ['-r', reportPath, '--options', optionsFile],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Gathering CustomObject names from options');
    expect(logs).to.include('Gathering (1/1) Account schema...');
    expect(logs).to.include('Preparing Data Dictionary');
    expect(logs).to.include(`Writing Data Dictionary: ${path.resolve(reportPath)}`);
    expect(mockOrg.soql).to.deep.equal([
      "SELECT QualifiedApiName, DurableId FROM EntityDefinition WHERE QualifiedApiName IN ('Account')",
      "SELECT QualifiedApiName,Description FROM FieldDefinition where EntityDefinition.DurableID='Account' ORDER BY QualifiedApiName",
    ]);

    const sheets = readSheets();
    expect(Object.keys(sheets)).to.deep.equal(['fields']);
    expect(sheets.fields).to.deep.equal([
      ['SObjectName', 'Name', 'Description', 'Label'],
      ['Account', 'Name', 'The account name', 'Account Name'],
      // Industry has no FieldDefinition record so the description stays empty
      ['Account', 'Industry', '', 'Industry'],
    ]);
    // the intermediate file is removed and the options file is rewritten
    expect(await Utils.pathExists(tmpSchemaFile())).to.be.false;
    expect(JSON.parse((await Utils.readFile(optionsFile))!).outputDefMap).to.deep.equal([['fields', fieldDefs]]);
  });

  it('returns the report path and sheet names as the result', async () => {
    await writeOptions();
    mockOrg.onDescribe('Account', accountDescribe);
    mockEntityDefinition();

    const { result, exitCode } = await runCommand(Dictionary, ['-r', reportPath, '--options', optionsFile], $$, mockOrg);

    expect(exitCode).to.equal(0);
    expect(result).to.deep.equal({ reportPath: path.resolve(reportPath), sheets: ['fields'] });
  });

  it('gets the object names from the org (filtering namespaces and exclusions) when the options list none', async () => {
    await writeOptions({ includeCustomObjectNames: [], excludeCustomObjectNames: ['Contact'] });
    mockOrg
      .stubMetadata('list', [
        { fullName: 'Contact' },
        { fullName: 'Account' },
        { fullName: 'ns__Packaged__c', namespacePrefix: 'ns' },
        { fullName: 'other__Hidden__c', namespacePrefix: 'other' },
      ])
      .onDescribe('Account', accountDescribe)
      .onDescribe('ns__Packaged__c', { name: 'ns__Packaged__c', fields: [{ name: 'Name', label: 'Packaged Name' }] })
      .onQuery(/FROM EntityDefinition/, [
        { QualifiedApiName: 'Account', DurableId: 'x' },
        { QualifiedApiName: 'ns__Packaged__c', DurableId: 'y' },
      ])
      .onQuery(/FROM FieldDefinition/, []);

    const { logs, warnings, exitCode } = await runCommand(
      Dictionary,
      ['-r', reportPath, '--options', optionsFile, '-n', 'ns'],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs.some((l) => l.startsWith('Gathering CustomObject names from Org: '))).to.be.true;
    expect(logs).to.include('Gathering (1/2) Account schema...');
    expect(logs).to.include('Gathering (2/2) ns__Packaged__c schema...');
    expect(mockOrg.describeCalls).to.deep.equal(['Account', 'ns__Packaged__c']);
    const rows = readSheets().fields.slice(1).map((r) => `${r[0]}.${r[1]}`);
    expect(rows).to.deep.equal(['Account.Name', 'Account.Industry', 'ns__Packaged__c.Name']);
  });

  it('looks up EntityDefinitions with one query for all the types and keeps the output order', async () => {
    const names = ['Obj1__c', 'Obj2__c', 'Obj3__c', 'Obj4__c', 'Obj5__c', 'Obj6__c', 'Obj7__c'];
    await writeOptions({ includeCustomObjectNames: [...names].reverse() });
    for (const n of names) {
      mockOrg.onDescribe(n, { name: n, fields: [{ name: 'Name', label: `${n} Name` }] });
    }
    mockOrg
      .onQuery(/FROM EntityDefinition/, (soql) =>
        names.filter((n) => soql.includes(`'${n}'`)).map((n) => ({ QualifiedApiName: n, DurableId: `id-${n}` }))
      )
      .onQuery(/FROM FieldDefinition/, (soql) => {
        const n = names.find((x) => soql.includes(`'id-${x}'`)) as string;
        return [{ QualifiedApiName: 'Name', Description: `desc ${n}` }];
      });

    const { logs, warnings, exitCode } = await runCommand(
      Dictionary,
      ['-r', reportPath, '--options', optionsFile],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    // before: 2 queries per type (14); now 1 EntityDefinition query + 1 FieldDefinition query per type (8)
    expect(mockOrg.soql.filter((q) => q.includes('FROM EntityDefinition'))).to.have.length(1);
    expect(mockOrg.soql.filter((q) => q.includes('FROM FieldDefinition'))).to.have.length(names.length);
    expect(mockOrg.soql).to.have.length(names.length + 1);
    expect(logs.filter((l) => l.startsWith('Gathering ('))).to.deep.equal(
      names.map((n, i) => `Gathering (${i + 1}/${names.length}) ${n} schema...`)
    );
    expect(readSheets().fields.slice(1)).to.deep.equal(names.map((n) => [n, 'Name', `desc ${n}`, `${n} Name`]));
  });

  it('records an ERROR row for objects that cannot be described', async () => {
    await writeOptions({ includeCustomObjectNames: ['Account', 'Bogus__c'] });
    mockOrg.onDescribe('Account', accountDescribe).onDescribe('Bogus__c', new Error('no such object'));
    mockEntityDefinition();

    const { warnings, exitCode } = await runCommand(
      Dictionary,
      ['-r', reportPath, '--options', optionsFile],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    const rows = readSheets().fields.slice(1);
    expect(rows.map((r) => r[0])).to.deep.equal(['Account', 'Account', 'Bogus__c']);
    expect(rows[2][1]).to.equal('ERROR: no such object');
  });

  it('adds a validationRules sheet when includeValidationRules is set', async () => {
    await writeOptions({
      includeValidationRules: true,
      outputDefMap: [
        ['fields', fieldDefs],
        ['validationRules', vrDefs],
      ],
    });
    mockOrg
      .onDescribe('Account', accountDescribe)
      .onQuery(/FROM ValidationRule WHERE Id='vr1'/, [{ Id: 'vr1', Metadata: { errorConditionFormula: 'ISBLANK(Name)' } }], {
        tooling: true,
      })
      .onQuery(
        /FROM ValidationRule$/,
        [
          {
            Id: 'vr1',
            Active: true,
            Description: 'd',
            EntityDefinition: { DeveloperName: 'Account' },
            ErrorDisplayField: 'Name',
            ErrorMessage: 'Name required',
          },
        ],
        { tooling: true }
      );
    mockEntityDefinition();

    const { logs, warnings, exitCode } = await runCommand(
      Dictionary,
      ['-r', reportPath, '--options', optionsFile],
      $$,
      mockOrg
    );

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Gathering ValidationRules...');
    expect(logs).to.include('Gathering (1/1) ValidationRules...');
    const sheets = readSheets();
    expect(Object.keys(sheets)).to.deep.equal(['fields', 'validationRules']);
    expect(sheets.validationRules).to.deep.equal([
      ['DeveloperName', 'Active', 'ErrorMessage', 'Formula'],
      ['Account', true, 'Name required', 'ISBLANK(Name)'],
    ]);
  });

  describe('with a tmp file (-t)', () => {
    const tmpFile = path.join(outDir, 'schema.tmp');

    it('builds the workbook from the file without querying the org', async () => {
      await writeOptions();
      await fs.writeFile(
        tmpFile,
        ['*fields', JSON.stringify(['Account', 'Name', 'desc', 'Account Name']), '*fields', JSON.stringify(['Lead', 'Name', '', 'Lead Name'])].join(Constants.EOL)
      );

      const { logs, warnings, exitCode } = await runCommand(
        Dictionary,
        ['-r', reportPath, '--options', optionsFile, '-t', tmpFile],
        $$,
        mockOrg
      );

      expect(warnings).to.deep.equal([]);
      expect(exitCode).to.equal(0);
      expect(logs).to.include(`Writing Xlsx file from tmp file ${tmpFile}...`);
      expect(mockOrg.soql).to.deep.equal([]);
      expect(readSheets().fields).to.deep.equal([
        ['SObjectName', 'Name', 'Description', 'Label'],
        ['Account', 'Name', 'desc', 'Account Name'],
        ['Lead', 'Name', '', 'Lead Name'],
      ]);
      // the supplied tmp file is not cleaned up in this mode
      expect(await Utils.pathExists(tmpFile)).to.be.true;
    });

    it('warns about lines that are too long for Excel and leaves them out', async () => {
      await writeOptions();
      const longLine = JSON.stringify(['Account', 'x'.repeat(Constants.MAX_EXCEL_LENGTH), '', '']);
      await fs.writeFile(
        tmpFile,
        ['*fields', JSON.stringify(['Account', 'Name', '', 'Account Name']), longLine].join(Constants.EOL)
      );

      const { warnings, exitCode } = await runCommand(
        Dictionary,
        ['-r', reportPath, '--options', optionsFile, '-t', tmpFile],
        $$,
        mockOrg
      );

      expect(exitCode).to.equal(0);
      expect(warnings).to.have.length(2);
      expect(warnings[0]).to.equal('Dictionary lines exceed max length for Excel: ');
      expect(warnings[1]).to.equal(longLine);
      expect(readSheets().fields).to.have.length(2);
    });

    it('logs and fails when the tmp file has invalid content', async () => {
      await writeOptions();
      await fs.writeFile(tmpFile, ['*fields', 'not json'].join(Constants.EOL));

      const { logs, warnings, exitCode } = await runCommand(
        Dictionary,
        ['-r', reportPath, '--options', optionsFile, '-t', tmpFile],
        $$,
        mockOrg
      );

      expect(exitCode).to.equal(1);
      expect(warnings).to.have.length(1);
      expect(logs.some((l) => l.startsWith('Error Preparing Data Dictionary: '))).to.be.true;
      expect(await Utils.pathExists(reportPath)).to.be.false;
    });

    it('logs and fails when the workbook cannot be written', async () => {
      await writeOptions();
      await fs.writeFile(tmpFile, ['*fields', JSON.stringify(['Account', 'Name', '', ''])].join(Constants.EOL));

      const { logs, exitCode } = await runCommand(
        Dictionary,
        ['-r', path.join(outDir, 'no-dir', 'x', 'report.xlsx'), '--options', optionsFile, '-t', tmpFile],
        $$,
        mockOrg
      );

      expect(exitCode).to.equal(1);
      expect(logs.some((l) => l.startsWith('Error Writing Data Dictionary: '))).to.be.true;
    });
  });
});
