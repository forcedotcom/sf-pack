import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { OptionsFactory } from '../../src/helpers/options-factory.js';
import SchemaOptions from '../../src/helpers/schema-options.js';
import SchemaUtils from '../../src/helpers/schema-utils.js';
import Utils from '../../src/helpers/utils.js';
import Setup from './setup.js';

const optionsPath = Setup.suiteTmp('schema-options', 'options.json');

describe('SchemaOptions Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('schema-options');
  });

  it('Creates New Object', async () => {
    const testOptions = await OptionsFactory.get(SchemaOptions);
    // It contains default data
    expect(testOptions).to.be.instanceOf(SchemaOptions);
    expect(testOptions!.outputDefMap).to.be.instanceOf(Map);
    for (const [name, outputDefs] of testOptions!.outputDefMap) {
      expect(name).to.be.a('string').that.is.not.empty;
      expect(outputDefs).to.be.an('array');
      expect(outputDefs.length).to.not.equal(0);
    }
    expect(testOptions!.excludeFieldIfTrueFilter).to.equal('');
  });
  describe('getDynamicCode Tests', () => {
    it('Works without outputDefs', async () => {
      const testOptions = await OptionsFactory.get(SchemaOptions);
      testOptions!.outputDefMap = new Map<string, string[]>();
      const dynamicCode = testOptions!.getDynamicCode();
      expect(dynamicCode).to.be.a('string');
      expect(dynamicCode).to.equal('main(); function main() { const row=[];return row; }');
    });
    it('Works with outputDefs', async () => {
      const testOptions = await OptionsFactory.get(SchemaOptions);
      const dynamicCode = testOptions!.getDynamicCode('fields');

      expect(dynamicCode).to.be.a('string');
      expect(dynamicCode).to.contain('main(); function main() { const row=[];');
      expect(dynamicCode).to.not.contain(`if( ${testOptions!.excludeFieldIfTrueFilter} ) { return []; } `);

      const recordTypeInfosDynamicCode = testOptions!.getDynamicCode('recordTypeInfos');
      expect(recordTypeInfosDynamicCode).to.be.a('string');
      expect(recordTypeInfosDynamicCode).to.contain('main(); function main() { const row=[];');
      expect(recordTypeInfosDynamicCode).to.not.contain(
        `if( ${testOptions!.excludeFieldIfTrueFilter} ) { return []; } `
      );

      const childObjectDynamicCode = testOptions!.getDynamicCode('childRelationships');
      expect(childObjectDynamicCode).to.be.a('string');
      expect(childObjectDynamicCode).to.contain('main(); function main() { const row=[];');
      expect(childObjectDynamicCode).to.not.contain(`if( ${testOptions!.excludeFieldIfTrueFilter} ) { return []; } `);

      for (const outputDef of testOptions!.outputDefMap.get('fields')!) {
        if (!outputDef.includes(SchemaUtils.ENTITY_DEFINITION)) {
          expect(dynamicCode).to.contain(`row.push(${outputDef.split('|')[1]});`);
        }
      }

      for (const outputDef of testOptions!.outputDefMap.get('recordTypeInfos')!) {
        expect(recordTypeInfosDynamicCode).to.contain(`row.push(${outputDef.split('|')[1]});`);
      }

      for (const outputDef of testOptions!.outputDefMap.get('childRelationships')!) {
        const field = outputDef.split('|')[1];
        expect(childObjectDynamicCode).to.contain(`row.push(${field});`);
      }
    });
    it('Works with excludeFieldIfTrueFilter', async () => {
      const testOptions = await OptionsFactory.get(SchemaOptions);
      testOptions!.excludeFieldIfTrueFilter = 'item.name == "mjm"';
      const dynamicCode = testOptions!.getDynamicCode('fields');

      expect(dynamicCode).to.be.a('string');
      expect(dynamicCode).to.contain('main(); function main() { const row=[];');

      expect(dynamicCode).to.contain(`if( ${testOptions!.excludeFieldIfTrueFilter} ) { return []; } `);

      for (const outputDef of testOptions!.outputDefMap.get('fields')!) {
        if (!outputDef.includes(SchemaUtils.ENTITY_DEFINITION)) {
          expect(dynamicCode).to.contain(`row.push(${outputDef.split('|')[1]});`);
        }
      }
    });
    it('Handles Nulls', async () => {
      const schemaOptions = new SchemaOptions();
      expect(await schemaOptions.load(null as unknown as string | undefined)).to.be.undefined;
    });
    it('Loads options', async () => {
      const schemaOptions = new SchemaOptions();
      schemaOptions.excludeCustomObjectNames = [];
      schemaOptions.includeCustomObjectNames = [];
      schemaOptions.outputDefMap = new Map<string, string[]>();
      await schemaOptions.load(optionsPath);
      expect(await Utils.pathExists(optionsPath)).to.be.true;
      expect(schemaOptions.outputDefMap.size).to.be.greaterThan(0);
    });
    it('Loads options (fields)', async () => {
      const schemaOptions = new SchemaOptions();
      await schemaOptions.load(null as unknown as string | undefined);
      schemaOptions.outputDefMap.set('fields', [
        `SchemaName|${SchemaUtils.CONTEXT_SCHEMA}.name`,
        `FieldName|${SchemaUtils.CONTEXT_FIELD}.name`,
        `Label|${SchemaUtils.CONTEXT_SCHEMA}.label`,
        `Datatype|${SchemaUtils.CONTEXT_SCHEMA}.type`,
        `Length|${SchemaUtils.CONTEXT_SCHEMA}.length`,
        `HelpText|${SchemaUtils.CONTEXT_SCHEMA}.inlineHelpText`,
        `PicklistValues|getPicklistValues(${SchemaUtils.CONTEXT_FIELD}).join(',')`,
        `PicklistValueDefault|getPicklistDefaultValue(${SchemaUtils.CONTEXT_FIELD})`,
      ]);
      let fields = schemaOptions.getEntityDefinitionFields();
      expect(fields).to.deep.equal([]);
      // expect(fields.length).to.be.greaterThan(0);

      fields = schemaOptions.getEntityDefinitionFields('fields');
      expect(fields).to.deep.equal([]);
      // expect(fields.length).to.be.greaterThan(0);

      fields = schemaOptions.getEntityDefinitionFields('bogus');
      expect(fields).to.deep.equal([]);
    });
    it('Loads options (recordTypeInfos)', async () => {
      const schemaOptions = new SchemaOptions();
      await schemaOptions.load(null as unknown as string | undefined);
      schemaOptions.outputDefMap.set('recordTypeInfos', [
        `SObjectName|${SchemaUtils.CONTEXT_SCHEMA}.name`,
        `RecordTypeName|${SchemaUtils.CONTEXT_FIELD}.name`,
        `RecordTypeLabel|${SchemaUtils.CONTEXT_FIELD}.developerName`,
        `IsMaster|${SchemaUtils.CONTEXT_FIELD}.master`,
      ]);
      const recordTypeInfos = schemaOptions.getEntityDefinitionFields('recordTypeInfos');
      expect(recordTypeInfos).to.be.an('array');
      expect(recordTypeInfos.length).to.equal(0);
    });
    it(`Saves`, async () => {
      let schemaOptions = new SchemaOptions();
      schemaOptions.outputDefMap.set('fields', [
        `SchemaName|${SchemaUtils.CONTEXT_SCHEMA}.name`,
        `FieldName|${SchemaUtils.CONTEXT_FIELD}.name`,
        `Label|${SchemaUtils.CONTEXT_SCHEMA}.label`,
        `Datatype|${SchemaUtils.CONTEXT_SCHEMA}.type`,
        `Length|${SchemaUtils.CONTEXT_SCHEMA}.length`,
        `HelpText|${SchemaUtils.CONTEXT_SCHEMA}.inlineHelpText`,
        `PicklistValues|getPicklistValues(${SchemaUtils.CONTEXT_FIELD}).join(',')`,
        `PicklistValueDefault|getPicklistDefaultValue(${SchemaUtils.CONTEXT_FIELD})`,
      ]);
      await schemaOptions.save(optionsPath);

      schemaOptions = (await OptionsFactory.get(SchemaOptions, optionsPath))!;
      // It contains default data
      expect(schemaOptions).to.be.instanceOf(SchemaOptions);
      expect(schemaOptions.outputDefMap.get('fields')).to.have.length(8);
    });
  });

  describe('definitions and persistence', () => {
    const gapsPath = Setup.suiteTmp('schema-options', 'gaps.json');
    afterEach(async () => {
      await Utils.deleteFile(gapsPath);
    });

    it('getDynamicCode emits an empty value for EntityDefinition columns and the filter first', () => {
      const options = new SchemaOptions();
      options.excludeFieldIfTrueFilter = 'field.custom';
      options.outputDefMap.set('s', ['A|field.name', `Desc|${SchemaUtils.ENTITY_DEFINITION}.Description`, 'B|field.label']);
      expect(options.getDynamicCode('s')).to.equal(
        "main(); function main() { const row=[];if( field.custom ) { return []; } row.push(field.name);row.push('');row.push(field.label);return row; }"
      );
    });

    it('uses the first output definition when no sheet name is given', () => {
      const options = new SchemaOptions();
      options.outputDefMap.set('first', ['A|field.name', `Desc|${SchemaUtils.ENTITY_DEFINITION}.Description`]);
      options.outputDefMap.set('second', ['B|field.label']);
      expect(options.getDynamicCode()).to.equal(options.getDynamicCode('first'));
      expect(options.getEntityDefinitionFields()).to.deep.equal(['Description']);
      expect(Array.from(options.getDefinitionMap().keys())).to.deep.equal(['A', 'Desc']);
      expect(options.getDefinitionHeaders()).to.deep.equal(['A', 'Desc']);
    });

    it('getEntityDefinitionFields returns only the EntityDefinition field names', () => {
      const options = new SchemaOptions();
      options.outputDefMap.set('s', [
        'A|field.name',
        `Desc|${SchemaUtils.ENTITY_DEFINITION}.Description`,
        `Pub|${SchemaUtils.ENTITY_DEFINITION}.PublisherId`,
      ]);
      expect(options.getEntityDefinitionFields('s')).to.deep.equal(['Description', 'PublisherId']);
      expect(options.getEntityDefinitionFields('missing')).to.deep.equal([]);
    });

    it('getDefinitionMap and getDefinitionHeaders split name|expression pairs', () => {
      const options = new SchemaOptions();
      options.outputDefMap.set('s', ['A|field.name', 'B|field.label']);
      expect(Array.from(options.getDefinitionMap('s').entries())).to.deep.equal([
        ['A', 'field.name'],
        ['B', 'field.label'],
      ]);
      expect(options.getDefinitionHeaders('s')).to.deep.equal(['A', 'B']);
      expect(options.getDefinitionMap('missing').size).to.equal(0);
      expect(options.getDefinitionHeaders('missing')).to.deep.equal([]);
    });

    it('round trips every setting through save and load', async () => {
      const options = new SchemaOptions();
      options.excludeCustomObjectNames = ['Skip__c'];
      options.includeCustomObjectNames = ['Keep__c'];
      options.excludeFieldIfTrueFilter = 'field.custom';
      options.includeValidationRules = true;
      options.outputDefMap.set('s', ['A|field.name']);
      await options.save(gapsPath);

      const loaded = await OptionsFactory.get(SchemaOptions, gapsPath);
      expect(loaded!.excludeCustomObjectNames).to.deep.equal(['Skip__c']);
      expect(loaded!.includeCustomObjectNames).to.deep.equal(['Keep__c']);
      expect(loaded!.excludeFieldIfTrueFilter).to.equal('field.custom');
      expect(loaded!.includeValidationRules).to.be.true;
      expect(Array.from(loaded!.outputDefMap.entries())).to.deep.equal([['s', ['A|field.name']]]);
    });

    it('serializes unset values as empty defaults', async () => {
      await new SchemaOptions().save(gapsPath);
      const json = JSON.parse(await fs.readFile(gapsPath, 'utf8'));
      expect(json).to.deep.equal({
        excludeCustomObjectNames: [],
        includeCustomObjectNames: [],
        excludeFieldIfTrueFilter: '',
        includeValidationRules: false,
        outputDefMap: [],
      });
    });

    it('rejects an options file that is not valid JSON', async () => {
      await fs.mkdir(Setup.suiteTmp('schema-options'), { recursive: true });
      await fs.writeFile(gapsPath, '{ not json');
      let message = '';
      try {
        await OptionsFactory.get(SchemaOptions, gapsPath);
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).to.not.equal('');
    });
  });
});
