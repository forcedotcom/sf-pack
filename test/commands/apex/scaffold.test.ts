import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { Config } from '@oclif/core';
import type { DescribeSObjectResult } from '@jsforce/jsforce-node';
import Scaffold from '../../../src/commands/apex/scaffold.js';
import Setup from '../../helpers/setup.js';
import Utils from '../../../src/helpers/utils.js';
import SfProject, { PackageDirectory } from '../../../src/helpers/sf-project.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';
import { ScaffoldOptions } from '../../../src/helpers/scaffold-options.js';

const simpleName = 'template__c';
const sObjectJsonFilePath = path.join(Setup.testFilesPath, simpleName + '.json');
const templateObject = await Setup.loadDescribeSObjectResult(sObjectJsonFilePath);
const scaffoldOptions = new ScaffoldOptions();

describe('Scaffold Tests', function () {
  after(async () => {
    await Setup.removeSuiteTmp('apex-scaffold');
  });

  beforeEach(async () => {
    
  });

  afterEach(async () => {
    
  });


  it('It Can Handle Nulls', async () => {
    const result = Scaffold.generateObjectApex(null, null);
    expect(result).to.be.undefined;
  });

  it('It Can Handle Null DescribeSObjectResult', async () => {
    const result = Scaffold.generateObjectApex(null, scaffoldOptions);
    expect(result).to.be.undefined;
  });

  it('It Can Handle Null ScaffoldOptions', async () => {
    const result = Scaffold.generateObjectApex(templateObject, null);
    expect(result).to.be.undefined;
  });


  describe('field value formatting', () => {
    const field = (name: string, type: string, extra: any = {}): any => ({ name, type, createable: true, ...extra });
    const apexFor = (fields: any[]): Map<string, string> => {
      const options = new ScaffoldOptions();
      options.excludeRules = new Map();
      return Scaffold.generateObjectApex({ name: 'Thing__c', fields } as unknown as DescribeSObjectResult, options)!;
    };

    it('quotes string-like values', () => {
      const result = apexFor([
        field('Name', 'string', { length: 80 }),
        field('Email__c', 'email'),
        field('Url__c', 'url'),
        field('Addr__c', 'address'),
        field('Pick__c', 'picklist', { picklistValues: [{ active: true, value: 'One' }] }),
      ]);
      expect(result.get('Name')).to.equal("Name = 'Name'");
      expect(result.get('Email__c')).to.equal("Email__c = 'Email__c@Email.email.org'");
      expect(result.get('Url__c')).to.equal("Url__c = 'https://www.salesforce.com/Url/index'");
      expect(result.get('Addr__c')).to.equal("Addr__c = '123 Addr__c St.'");
      expect(result.get('Pick__c')).to.equal("Pick__c = 'One'");
    });

    it('leaves numbers and booleans unquoted and suffixes longs with L', () => {
      const result = apexFor([
        field('Num__c', 'double', { precision: 5, scale: 2 }),
        field('Int__c', 'int', { precision: 4, scale: 0 }),
        field('Long__c', 'long', { precision: 6, scale: 0 }),
        field('Flag__c', 'boolean'),
      ]);
      expect(result.get('Num__c')).to.match(/^Num__c = \d+\.\d+$/);
      expect(result.get('Int__c')).to.match(/^Int__c = \d{4}$/);
      expect(result.get('Long__c')).to.match(/^Long__c = \d{6}L$/);
      expect(result.get('Flag__c')).to.match(/^Flag__c = (true|false)$/);
    });

    it('uses Apex expressions for date and time types', () => {
      const result = apexFor([field('D__c', 'date'), field('DT__c', 'datetime'), field('T__c', 'time')]);
      expect(result.get('D__c')).to.equal('D__c = Date.today()');
      expect(result.get('DT__c')).to.equal('DT__c = Datetime.now()');
      expect(result.get('T__c')).to.equal('T__c = Time.newInstance(0, 0, 0, 0)');
    });

    it('skips excluded fields and passes the raw value through for unknown types', () => {
      const options = new ScaffoldOptions();
      options.excludeRules = new Map([['createable', false]]);
      const result = Scaffold.generateObjectApex(
        {
          name: 'Thing__c',
          fields: [field('Skip__c', 'string', { createable: false }), field('Weird__c', 'mystery')],
        } as unknown as DescribeSObjectResult,
        options
      );
      expect(Array.from(result!.keys())).to.deep.equal(['Weird__c']);
    });
  });

  describe('generateTestSetupCode', () => {
    const options = new ScaffoldOptions();
    options.excludeRules = new Map();
    let scaffold: Scaffold;
    before(async () => {
      scaffold = new Scaffold([], await Config.load(process.cwd()));
    });

    it('returns undefined without all of its arguments', () => {
      expect(scaffold.generateTestSetupCode(null as unknown as string, templateObject, options)).to.be.undefined;
      expect(scaffold.generateTestSetupCode('x', null as unknown as DescribeSObjectResult, options)).to.be.undefined;
      expect(scaffold.generateTestSetupCode('x', templateObject, null as unknown as ScaffoldOptions)).to.be.undefined;
    });

    it('generates a test class with a comma separated, sorted field list', () => {
      const schema = {
        name: 'My_Obj__c',
        fields: [
          { name: 'B__c', type: 'date' },
          { name: 'A__c', type: 'datetime' },
        ],
      };
      const result = scaffold.generateTestSetupCode('My_Obj', schema as unknown as DescribeSObjectResult, options);
      expect(result.name).to.equal('MyObjTest');
      expect(result.contents.split('\n')).to.deep.equal([
        '// This class was generated by the acu-pack:apex:scaffold command.',
        '@IsTest',
        'public with sharing class MyObjTest {',
        '',
        '\t@TestSetup',
        '\tstatic void setupTestData() {',
        '\t\t// Create instance',
        '\t\tMy_Obj__c myObjTest = new My_Obj__c( ',
        '\t\t\tA__c = Datetime.now(),',
        '\t\t\tB__c = Date.today()',
        '\t\t);',
        '\t\tinsert myObjTest;',
        '\t}',
        '}',
      ]);
    });

    it('truncates long class names to leave room for the Test suffix', () => {
      const long = 'A'.repeat(60);
      const result = scaffold.generateTestSetupCode(long, { name: long, fields: [] } as unknown as DescribeSObjectResult, options);
      expect(result.name).to.equal('A'.repeat(36) + 'Test');
    });
  });

  describe('command', () => {
    const $$ = new MockTestContext();
    const work = path.resolve(Setup.suiteTmp('apex-scaffold'));
    const originalCwd = process.cwd();
    let mockOrg: MockOrg;

    beforeEach(async () => {
      await fs.rm(work, { recursive: true, force: true });
      await fs.mkdir(work, { recursive: true });
      mockOrg = new MockOrg($$);
      await mockOrg.init();
      const project = new SfProject();
      const dir = new PackageDirectory();
      dir.path = 'force-app';
      dir.default = true;
      project.packageDirectories = [dir];
      project.sourceApiVersion = '61.0';
      $$.SANDBOX.stub(SfProject, 'default').resolves(project);
      process.chdir(work);
    });
    afterEach(async () => {
      process.chdir(originalCwd);
      await fs.rm(work, { recursive: true, force: true });
    });

    const classDir = path.join('force-app', 'main', 'default', 'classes');

    it('describes the SObject and writes the test class and its meta file', async () => {
      mockOrg.onDescribe('Template__c', templateObject);
      const { logs, warnings, exitCode } = await runCommand(Scaffold, ['-s', 'Template__c'], $$, mockOrg);

      expect(warnings).to.deep.equal([]);
      expect(exitCode).to.equal(0);
      expect(mockOrg.describeCalls).to.deep.equal(['Template__c']);
      expect(logs).to.deep.equal([
        'Retrieving Schemas...',
        'Reading ./sf-project.json file...',
        'Generating Apex cls & cls-meta files...',
        '\tTemplate',
        'Done.',
      ]);
      const cls = await fs.readFile(path.join(work, classDir, 'TemplateTest.cls'), 'utf8');
      expect(cls).to.contain('public with sharing class TemplateTest {');
      expect(cls).to.contain('Template__c templateTest = new Template__c(');
      // default options exclude non-createable fields
      expect(cls).to.contain('Text__c = ');
      expect(cls).to.not.contain('CreatedDate = ');
      expect(cls).to.not.contain('IsDeleted = ');
      const meta = await fs.readFile(path.join(work, classDir, 'TemplateTest.cls-meta.xml'), 'utf8');
      expect(meta).to.contain('<apiVersion>61.0</apiVersion>');
      expect(meta).to.contain('<status>Active</status>');
    });

    it('returns the paths of the files written as the result', async () => {
      mockOrg.onDescribe('Template__c', templateObject);
      const { result } = await runCommand(Scaffold, ['-s', 'Template__c'], $$, mockOrg);

      const prefix = './force-app/main/default/classes/';
      expect(result).to.deep.equal({ files: [`${prefix}TemplateTest.cls`, `${prefix}TemplateTest.cls-meta.xml`] });
    });

    it('describes a repeated SObject only once (schema cache hits)', async () => {
      mockOrg.onDescribe('Template__c', templateObject);
      const { exitCode } = await runCommand(Scaffold, ['-s', 'Template__c,Template__c'], $$, mockOrg);
      expect(exitCode).to.equal(0);
      expect(mockOrg.describeCalls).to.deep.equal(['Template__c']);
    });

    it('generates one class per SObject', async () => {
      mockOrg.onDescribe('Template__c', templateObject);
      mockOrg.onDescribe('Other__c', {
        name: 'Other__c',
        fields: [{ name: 'Name', type: 'string', createable: true }],
      });
      const { exitCode } = await runCommand(Scaffold, ['-s', 'Template__c,Other__c'], $$, mockOrg);
      expect(exitCode).to.equal(0);
      expect(mockOrg.describeCalls).to.deep.equal(['Template__c', 'Other__c']);
      expect((await fs.readdir(path.join(work, classDir))).sort()).to.deep.equal([
        'OtherTest.cls',
        'OtherTest.cls-meta.xml',
        'TemplateTest.cls',
        'TemplateTest.cls-meta.xml',
      ]);
    });

    it('honors the exclude rules of an options file', async () => {
      mockOrg.onDescribe('Template__c', templateObject);
      const optionsFile = path.join(work, 'scaffold-options.json');
      // exclude every nillable field
      await fs.writeFile(
        optionsFile,
        JSON.stringify({ metaDataTypes: [], excludeRules: [['nillable', true]], version: 1 })
      );
      const { exitCode, warnings } = await runCommand(Scaffold, ['-s', 'Template__c', '--options', optionsFile], $$, mockOrg);
      expect(warnings).to.deep.equal([]);
      expect(exitCode).to.equal(0);
      const cls = await fs.readFile(path.join(work, classDir, 'TemplateTest.cls'), 'utf8');
      expect(cls).to.not.contain('Text__c = ');
      expect(cls).to.contain('Checkbox__c = ');
      expect(cls).to.contain('OwnerId = ');
    });

    it('creates the default options file and does no work when --options does not exist', async () => {
      mockOrg.onDescribe('Template__c', templateObject);
      const optionsFile = path.join(work, 'missing-scaffold-options.json');
      const { logs, warnings, exitCode } = await runCommand(Scaffold, ['-s', 'Template__c', '--options', optionsFile], $$, mockOrg);

      expect(warnings).to.deep.equal([]);
      expect(exitCode).to.equal(0);
      expect(logs).to.include(`Created default options file: ${optionsFile}. Update it and re-run the command.`);
      expect(await Utils.pathExists(optionsFile)).to.be.true;
      expect(JSON.parse(await fs.readFile(optionsFile, 'utf8'))).to.be.an('object');
      expect(mockOrg.describeCalls).to.deep.equal([]);
      expect(mockOrg.soql).to.deep.equal([]);
      expect(mockOrg.connectionRequests).to.deep.equal([]);
      expect(await Utils.pathExists(path.join(work, classDir))).to.be.false;
    });

    it('does not use -o for the options flag (reserved for target-org)', () => {
      expect(Scaffold.flags.options.char).to.be.undefined;
    });

    it('skips a schema when no test setup code can be generated', async () => {
      mockOrg.onDescribe('Template__c', templateObject);
      $$.SANDBOX.stub(Scaffold.prototype, 'generateTestSetupCode').returns(undefined);
      const { warnings, exitCode } = await runCommand(Scaffold, ['-s', 'Template__c'], $$, mockOrg);
      expect(warnings).to.deep.equal(['Unable to generate test setup code for: Template.']);
      expect(exitCode).to.equal(1);
      expect(await Utils.pathExists(path.join(work, classDir, 'TemplateTest.cls'))).to.be.false;
    });

    it('reports a schema without a fields member', async () => {
      mockOrg.onDescribe('Bad__c', { name: 'Bad__c' });
      const { warnings, exitCode } = await runCommand(Scaffold, ['-s', 'Bad__c'], $$, mockOrg);
      expect(warnings).to.deep.equal(['The returned schema does not contain a fields member.']);
      expect(exitCode).to.equal(1);
      expect(await Utils.pathExists(path.join(work, classDir))).to.be.false;
    });

    it('reports a describe failure', async () => {
      mockOrg.onDescribe('Missing__c', new Error('NOT_FOUND: The requested resource does not exist'));
      const { warnings, exitCode } = await runCommand(Scaffold, ['-s', 'Missing__c'], $$, mockOrg);
      expect(exitCode).to.equal(1);
      expect(warnings.join('\n')).to.contain('NOT_FOUND');
    });
  });
});
