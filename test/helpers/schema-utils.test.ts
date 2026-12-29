import * as vm from 'node:vm';
import { expect } from 'chai';
import { OptionsFactory } from '../../src/helpers/options-factory.js';
import SchemaOptions from '../../src/helpers/schema-options.js';
import SchemaUtils from '../../src/helpers/schema-utils.js';
import Utils from '../../src/helpers/utils.js';
import Setup from './setup.js';

describe('SchemaUtils Tests', () => {
  const schema = {
    name: 'Schema0',
    fields: [
      {
        label: 'Field 0',
        length: 1,
        mask: null,
        maskType: null,
        name: 'Field0',
        inlineHelpText: 'Help Text 0',
        picklistValues: [
          {
            active: true,
            value: 'PL1',
            defaultValue: true,
          },
          {
            active: true,
            value: 'PL2',
          },
        ],
      },
      {
        label: 'Field 1',
        length: 2,
        mask: null,
        maskType: null,
        name: 'Field1',
        inlineHelpText: 'Help Text 1',
        picklistValues: [
          {
            active: true,
            value: 'PL1',
            defaultValue: true,
          },
          {
            active: true,
            value: 'PL2',
          },
        ],
      },
    ],
    childRelationships: [
      {
        childSObject: 'childObject',
        field: 'field1__c',
        relationshipName: 'fields__r',
      },
    ],
    recordTypeInfos: [
      {
        name: 'recordType',
        developerName: 'recordType',
        master: true,
      },
      {
        name: 'recordType1',
        developerName: 'recordType1',
        master: false,
      },
    ],
  };
  let testOptions: SchemaOptions;

  beforeEach(async () => {
    testOptions = (await OptionsFactory.get(SchemaOptions))!;
    testOptions.outputDefMap.clear();
    testOptions.outputDefMap.set('fields', [
      `SchemaName|${SchemaUtils.CONTEXT_SCHEMA}.name`,
      `FieldName|${SchemaUtils.CONTEXT_FIELD}.name`,
      `Label|${SchemaUtils.CONTEXT_SCHEMA}.label`,
      `Datatype|${SchemaUtils.CONTEXT_SCHEMA}.type`,
      `Length|${SchemaUtils.CONTEXT_SCHEMA}.length`,
      `HelpText|${SchemaUtils.CONTEXT_SCHEMA}.inlineHelpText`,
      `PicklistValues|getPicklistValues(${SchemaUtils.CONTEXT_FIELD}).join(',')`,
      `PicklistValueDefault|getPicklistDefaultValue(${SchemaUtils.CONTEXT_FIELD})`,
    ]);

    testOptions.outputDefMap.set('recordTypeInfos', [
      `SObjectName|${SchemaUtils.CONTEXT_SCHEMA}.name`,
      `RecordTypeName|${SchemaUtils.CONTEXT_FIELD}.name`,
      `RecordTypeLabel|${SchemaUtils.CONTEXT_FIELD}.developerName`,
      `IsMaster|${SchemaUtils.CONTEXT_FIELD}.master`,
    ]);
    testOptions.outputDefMap.set(`childRelationships`, [
      `SObjectName|${SchemaUtils.CONTEXT_SCHEMA}.name`,
      `RecordTypeName|${SchemaUtils.CONTEXT_FIELD}.name`,
      `RecordTypeLabel|${SchemaUtils.CONTEXT_FIELD}.developerName`,
      `IsMaster|${SchemaUtils.CONTEXT_FIELD}.master`,
    ]);
    testOptions.excludeFieldIfTrueFilter = '';
  });
  describe('getDynamicSchemaData Tests', () => {
    it('Can Handle Nulls', () => {
      expect(() => Array.from(SchemaUtils.getDynamicSchemaData(null, null as unknown as string, null as unknown as any[]))).to.throw(
        'The schema argument cannot be null.'
      );
    });
    it('Can Handle bad schema', () => {
      const schemaTest: any = {};
      schemaTest['test'] = [];
      expect(() => Array.from(SchemaUtils.getDynamicSchemaData(schemaTest, null as unknown as string, null as unknown as any[]))).to.throw(
        'The schema argument does not contains a fields member.'
      );
    });

    it('Can Handle Null code', () => {
      const schemaTest: any = {};
      schemaTest['fields'] = [];
      expect(() => Array.from(SchemaUtils.getDynamicSchemaData(schemaTest, null as unknown as string, null as unknown as any[]))).to.throw(
        'The dynamicCode argument cannot be null.'
      );
    });

    it('Can Handle Null Collection', () => {
      const schemaTest: any = {};
      schemaTest['fields'] = [];
      expect(() => Array.from(SchemaUtils.getDynamicSchemaData(schemaTest, 'dynamic code', null as unknown as any[]))).to.throw(
        'The collection argument cannot be null.'
      );
    });

    it('Works with schema', () => {
      testOptions.excludeFieldIfTrueFilter = '';
      for (const [name, outputDefs] of testOptions.outputDefMap) {
        const collection: any[] = (schema as Record<string, any>)[name];
        expect(collection).to.be.an('array');

        const code = testOptions.getDynamicCode(name);
        expect(code).to.be.a('string').that.is.not.empty;

        for (const row of SchemaUtils.getDynamicSchemaData(schema, code, collection)) {
          expect(row).to.be.an('array');
          expect(row.length).equals(outputDefs.length);
        }
      }
    });
    it('Works with schema and exclude filter', () => {
      testOptions.excludeFieldIfTrueFilter = `${SchemaUtils.CONTEXT_FIELD}.label == "Field 0"`;
      const rows = [];
      const outputDefs = testOptions.outputDefMap.get('fields');
      const code = testOptions.getDynamicCode('fields');
      for (const row of SchemaUtils.getDynamicSchemaData(schema, code, schema.fields)) {
        expect(row).to.be.an('array');
        if (row.length !== 0) {
          expect(row.length).equals(outputDefs!.length);
          rows.push(row);
        }
      }
      expect(rows.length).equals(schema.fields.length - 1);
    });
    it('Produces the same rows as evaluating each row in a new context', () => {
      const code = testOptions.getDynamicCode('fields');
      const rows = Array.from(SchemaUtils.getDynamicSchemaData(schema, code, schema.fields));
      expect(rows).to.have.length(schema.fields.length);
      const expected = schema.fields.map((field) =>
        vm.runInNewContext(code, {
          schema,
          ctx: field,
          getPicklistValues: (fld: any) =>
            (fld.picklistValues ?? []).map((p: any) => `${p.active ? '' : '(-)'}${p.value as string}`),
          getPicklistDefaultValue: (fld: any) =>
            (fld.picklistValues ?? []).find((p: any) => p.active && p.defaultValue)?.value,
        })
      );
      expect(JSON.stringify(rows)).to.equal(JSON.stringify(expected));
      expect(rows[0]).to.deep.include.members(['Field0', 'PL1,PL2', 'PL1']);
      expect(rows[1]).to.deep.include.members(['Field1', 'PL1,PL2', 'PL1']);
    });
    it('Does not leak the per-row variable between calls', () => {
      const code = `[${SchemaUtils.CONTEXT_FIELD}.name]`;
      const first = Array.from(SchemaUtils.getDynamicSchemaData(schema, code, [{ name: 'a' }, { name: 'b' }]));
      const second = Array.from(SchemaUtils.getDynamicSchemaData(schema, code, [{ name: 'c' }]));
      expect(JSON.stringify(first)).to.equal('[["a"],["b"]]');
      expect(JSON.stringify(second)).to.equal('[["c"]]');
    });
    it('Get Schema name from file', async () => {
      let count = 0;
      for await (const fileName of Utils.getFiles(Setup.sourceForceAppRoot, true)) {
        expect(SchemaUtils.getMetadataBaseName(fileName)).to.be.a('string').that.is.not.empty;
        count++;
      }
      expect(count).to.be.greaterThan(0);
    });
  });
});
